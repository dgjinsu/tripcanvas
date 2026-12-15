import { describe, expect, it } from "vitest";
import { makeToken, MemoryStorage } from "../test/helpers";
import {
  findTripIdByInviteCode,
  inviteKey,
  listUsableTokens,
  readInviteCode,
  readUsableToken,
  removeToken,
  saveJoin,
  saveToken,
  tokenKey,
} from "./tokenStorage";

const now = Date.now();

describe("저장 키", () => {
  it("여행마다 토큰과 초대 코드 키가 있다", () => {
    expect(tokenKey("t-1")).toBe("tripcanvas.token.t-1");
    expect(inviteKey("t-1")).toBe("tripcanvas.invite.t-1");
  });
});

describe("readUsableToken", () => {
  it("저장한 토큰과 내용을 돌려준다", () => {
    const storage = new MemoryStorage();
    const token = makeToken({ trip: "t-1", sub: "p-1" });
    saveToken(storage, "t-1", token);
    expect(readUsableToken(storage, "t-1", now)).toEqual({
      token,
      claims: expect.objectContaining({
        participantId: "p-1",
        tripId: "t-1",
      }) as unknown,
    });
  });

  it("없거나 만료됐거나 다른 여행의 토큰이면 null이다", () => {
    const storage = new MemoryStorage();
    expect(readUsableToken(storage, "t-1", now)).toBeNull();

    saveToken(
      storage,
      "t-1",
      makeToken({ trip: "t-1", exp: Math.floor(now / 1000) - 1 }),
    );
    expect(readUsableToken(storage, "t-1", now)).toBeNull();

    saveToken(storage, "t-1", makeToken({ trip: "t-2" }));
    expect(readUsableToken(storage, "t-1", now)).toBeNull();

    saveToken(storage, "t-1", "망가진 토큰");
    expect(readUsableToken(storage, "t-1", now)).toBeNull();
  });

  it("지운 토큰은 읽지 않는다", () => {
    const storage = new MemoryStorage();
    saveToken(storage, "t-1", makeToken({ trip: "t-1" }));
    removeToken(storage, "t-1");
    expect(readUsableToken(storage, "t-1", now)).toBeNull();
  });
});

describe("listUsableTokens", () => {
  it("쓸 수 있는 토큰이 있는 여행만 돌려준다", () => {
    const storage = new MemoryStorage();
    const now = Date.now();
    saveToken(storage, "t-1", makeToken({ trip: "t-1", sub: "p-1" }));
    saveToken(storage, "t-2", makeToken({ trip: "t-2", exp: 1 }));
    saveToken(storage, "t-3", makeToken({ trip: "t-other" }));
    saveJoin(storage, "t-4", makeToken({ trip: "t-4", role: "VIEW" }), "code");
    storage.setItem("다른 키", "x");

    const list = listUsableTokens(storage, now);
    expect(list.map((t) => t.tripId).sort()).toEqual(["t-1", "t-4"]);
    expect(list.find((t) => t.tripId === "t-4")?.stored.claims.role).toBe(
      "VIEW",
    );
  });
});

describe("초대 코드", () => {
  it("입장하면 토큰과 초대 코드를 함께 둔다", () => {
    const storage = new MemoryStorage();
    const token = makeToken({ trip: "t-1" });
    saveJoin(storage, "t-1", token, "code-a");
    expect(storage.getItem("tripcanvas.token.t-1")).toBe(token);
    expect(readInviteCode(storage, "t-1")).toBe("code-a");
  });

  it("초대 코드로 여행 id를 찾는다", () => {
    const storage = new MemoryStorage();
    storage.setItem("tripcanvas.token.t-1", "x");
    saveJoin(storage, "t-1", "x", "code-a");
    saveJoin(storage, "t-2", "y", "code-b");
    expect(findTripIdByInviteCode(storage, "code-b")).toBe("t-2");
    expect(findTripIdByInviteCode(storage, "code-c")).toBeNull();
  });
});
