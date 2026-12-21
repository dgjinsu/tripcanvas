import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import { makeToken, MemoryStorage } from "../test/helpers";
import { resolveTripAccess, type AccessDeps } from "./resolveTripAccess";
import { saveJoin, saveToken } from "./tokenStorage";

const expired = Math.floor(Date.now() / 1000) - 10;

function deps(overrides: Partial<AccessDeps> = {}): AccessDeps {
  return {
    storage: new MemoryStorage(),
    now: () => Date.now(),
    isLoggedIn: () => Promise.resolve(false),
    issueOwnerToken: () =>
      Promise.reject(new ApiError(401, "UNAUTHORIZED", null)),
    ...overrides,
  };
}

describe("resolveTripAccess", () => {
  it("저장된 토큰이 쓸 만하면 서버에 묻지 않는다", async () => {
    const d = deps({ isLoggedIn: vi.fn(() => Promise.resolve(true)) });
    const token = makeToken({ trip: "t-1" });
    saveToken(d.storage, "t-1", token);
    await expect(resolveTripAccess("t-1", d)).resolves.toMatchObject({
      kind: "token",
      token,
    });
    expect(d.isLoggedIn).not.toHaveBeenCalled();
  });

  it("토큰이 만료됐고 만든 사람이면 세션으로 다시 받아 저장한다", async () => {
    const fresh = makeToken({ trip: "t-1" });
    const d = deps({
      isLoggedIn: () => Promise.resolve(true),
      issueOwnerToken: () => Promise.resolve(fresh),
    });
    saveToken(d.storage, "t-1", makeToken({ trip: "t-1", exp: expired }));
    await expect(resolveTripAccess("t-1", d)).resolves.toMatchObject({
      kind: "token",
      token: fresh,
    });
    expect(d.storage.getItem("tripcanvas.token.t-1")).toBe(fresh);
  });

  it("손님은 그때 쓴 초대 코드의 입장 화면으로 보낸다", async () => {
    const d = deps();
    saveJoin(
      d.storage,
      "t-1",
      makeToken({ trip: "t-1", exp: expired }),
      "code-a",
    );
    await expect(resolveTripAccess("t-1", d)).resolves.toEqual({
      kind: "join",
      inviteCode: "code-a",
    });
  });

  it("로그인했지만 내 여행이 아니면 초대 코드를 찾고, 없으면 거절이다", async () => {
    const d = deps({
      isLoggedIn: () => Promise.resolve(true),
      issueOwnerToken: () =>
        Promise.reject(new ApiError(403, "FORBIDDEN", null)),
    });
    await expect(resolveTripAccess("t-1", d)).resolves.toEqual({
      kind: "forbidden",
    });
    saveJoin(d.storage, "t-1", "x", "code-a");
    await expect(resolveTripAccess("t-1", d)).resolves.toEqual({
      kind: "join",
      inviteCode: "code-a",
    });
  });

  it("약관에 동의하지 않았으면 초대 코드를 찾고, 없으면 동의를 받으러 간다 (결정 0093)", async () => {
    const d = deps({
      isLoggedIn: () => Promise.resolve(true),
      issueOwnerToken: () =>
        Promise.reject(new ApiError(403, "CONSENT_REQUIRED", null)),
    });
    await expect(resolveTripAccess("t-1", d)).resolves.toEqual({
      kind: "consent",
    });
    // 초대받은 사람은 동의 없이 들어온다. 남의 여행일 수 있다.
    saveJoin(d.storage, "t-1", "x", "code-a");
    await expect(resolveTripAccess("t-1", d)).resolves.toEqual({
      kind: "join",
      inviteCode: "code-a",
    });
  });

  it("서버에 닿지 못하면 만료된 토큰이라도 이 기기의 것을 쓴다 (결정 0077)", async () => {
    const offline = () => Promise.reject(new ApiError(0, null, null));
    const d = deps({ isLoggedIn: offline });
    const old = makeToken({ trip: "t-1", exp: expired });
    saveToken(d.storage, "t-1", old);
    await expect(resolveTripAccess("t-1", d)).resolves.toMatchObject({
      kind: "token",
      token: old,
    });
    // 서버가 거절한 토큰은 지운 뒤라 쓸 것이 없다.
    await expect(
      resolveTripAccess("t-1", d, { discardStored: true }),
    ).rejects.toMatchObject({ status: 0 });
    // 다른 여행의 토큰은 쓰지 않는다.
    saveToken(d.storage, "t-1", makeToken({ trip: "t-2", exp: expired }));
    await expect(resolveTripAccess("t-1", d)).rejects.toMatchObject({
      status: 0,
    });
  });

  it("서버가 닿았는데 실패하면 만료된 토큰을 쓰지 않는다", async () => {
    const d = deps({
      isLoggedIn: () => Promise.reject(new ApiError(500, null, null)),
    });
    saveToken(d.storage, "t-1", makeToken({ trip: "t-1", exp: expired }));
    await expect(resolveTripAccess("t-1", d)).rejects.toMatchObject({
      status: 500,
    });
  });

  it("로그인하지 않았고 초대 코드도 없으면 로그인을 묻는다", async () => {
    await expect(resolveTripAccess("t-1", deps())).resolves.toEqual({
      kind: "login",
    });
  });

  it("없는 여행이면 notFound다", async () => {
    const d = deps({
      isLoggedIn: () => Promise.resolve(true),
      issueOwnerToken: () =>
        Promise.reject(new ApiError(404, "NOT_FOUND", null)),
    });
    await expect(resolveTripAccess("t-1", d)).resolves.toEqual({
      kind: "notFound",
    });
  });

  it("서버가 거절한 토큰은 지우고 다시 받는다", async () => {
    const fresh = makeToken({ trip: "t-1", sub: "p-2" });
    const d = deps({
      isLoggedIn: () => Promise.resolve(true),
      issueOwnerToken: () => Promise.resolve(fresh),
    });
    saveToken(d.storage, "t-1", makeToken({ trip: "t-1" }));
    await expect(
      resolveTripAccess("t-1", d, { discardStored: true }),
    ).resolves.toMatchObject({ kind: "token", token: fresh });
  });

  it("서버에 닿지 못하면 오류를 그대로 던진다", async () => {
    const d = deps({
      isLoggedIn: () => Promise.resolve(true),
      issueOwnerToken: () => Promise.reject(new ApiError(0, null, null)),
    });
    await expect(resolveTripAccess("t-1", d)).rejects.toMatchObject({
      status: 0,
    });
  });
});
