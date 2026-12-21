import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import type { Participant, Trip, TripSummary } from "../api/endpoints";
import { tokenKey } from "../auth/tokenStorage";
import { makeToken, MemoryStorage } from "../test/helpers";
import {
  initialTripId,
  issueShareToken,
  loadShareTrips,
  otherNames,
  type ShareTripsDeps,
} from "./shareTrips";

const OWNER: Participant = {
  id: "p-1",
  nickname: "진수",
  color: "#2563EB",
  owner: true,
};
const MINJI: Participant = {
  id: "p-2",
  nickname: "민지",
  color: "#DB2777",
  owner: false,
};
const GONE: Participant = { ...MINJI, id: "p-3", removed: true };

function trip(id: string, startDate = "2027-01-10"): Trip {
  return { id, title: id, startDate, endDate: startDate, region: "부산" };
}

function unauthorized() {
  return new ApiError(401, "UNAUTHORIZED", null);
}

function setup({
  mine,
  tokens = {},
  getTrip,
}: {
  mine?: TripSummary[];
  tokens?: Record<string, "EDIT" | "VIEW">;
  getTrip?: ShareTripsDeps["getTrip"];
}) {
  const storage = new MemoryStorage();
  for (const [id, role] of Object.entries(tokens)) {
    storage.setItem(tokenKey(id), makeToken({ trip: id, role }));
  }
  const deps: ShareTripsDeps = {
    storage,
    // 여행 순서는 여행지의 오늘로 본다. 토큰은 지금부터 30일 뒤에 만료되어 이때 모두 쓸 수 있다.
    now: () => Date.parse("2026-12-16T12:00:00+09:00"),
    listMyTrips: () =>
      mine ? Promise.resolve(mine) : Promise.reject(unauthorized()),
    getTrip: getTrip ?? ((id) => Promise.resolve(trip(id))),
    getParticipants: () => Promise.resolve([OWNER, MINJI, GONE]),
  };
  return { storage, load: () => loadShareTrips(deps) };
}

const summary = (t: Trip): TripSummary => ({
  ...t,
  pinCount: 0,
  participants: [OWNER],
});

describe("loadShareTrips", () => {
  it("로그인하지 않아도 이 기기의 편집 권한 여행을 고를 수 있다", async () => {
    const result = await setup({ tokens: { a: "EDIT" } }).load();
    expect(result.loggedIn).toBe(false);
    expect(result.error).toBeNull();
    expect(result.trips).toHaveLength(1);
    expect(result.trips[0]).toMatchObject({ mine: false, trip: { id: "a" } });
    // 내보낸 사람은 뺀다.
    expect(result.trips[0]?.participants).toEqual([OWNER, MINJI]);
    expect(initialTripId(result.trips)).toBe("a");
  });

  it("보기 권한 여행은 빼고 수만 센다", async () => {
    const result = await setup({ tokens: { a: "VIEW" } }).load();
    expect(result.trips).toEqual([]);
    expect(result.viewOnly).toBe(1);
    expect(initialTripId(result.trips)).toBeNull();
  });

  it("내 여행은 토큰이 없어도 나오고 두 번 나오지 않는다", async () => {
    const result = await setup({
      mine: [summary(trip("a")), summary(trip("b"))],
      tokens: { a: "EDIT", b: "VIEW" },
    }).load();
    expect(result.trips.map((t) => [t.trip.id, t.mine])).toEqual([
      ["a", true],
      ["b", true],
    ]);
    expect(result.trips[0]?.token).not.toBeNull();
    expect(result.trips[1]?.token).toBeNull();
    expect(result.trips.map((t) => t.viewHere)).toEqual([false, true]);
    expect(result.viewOnly).toBe(0);
    expect(initialTripId(result.trips)).toBeNull();
  });

  it("다가오는 여행을 먼저, 지난 여행을 뒤에 둔다", async () => {
    const result = await setup({
      mine: [
        summary(trip("지난", "2026-01-01")),
        summary(trip("먼", "2027-05-01")),
        summary(trip("가까운", "2026-12-20")),
      ],
    }).load();
    expect(result.trips.map((t) => t.trip.id)).toEqual([
      "가까운",
      "먼",
      "지난",
    ]);
  });

  it("거절된 토큰은 지우고 그 여행을 뺀다", async () => {
    const t = setup({
      tokens: { a: "EDIT", b: "EDIT" },
      getTrip: (id) =>
        id === "a" ? Promise.reject(unauthorized()) : Promise.resolve(trip(id)),
    });
    const result = await t.load();
    expect(result.trips.map((o) => o.trip.id)).toEqual(["b"]);
    expect(t.storage.getItem(tokenKey("a"))).toBeNull();
    expect(result.error).toBeNull();
  });

  it("서버가 답하지 않으면 토큰을 두고 오류를 알린다", async () => {
    const down = new ApiError(0, null, null);
    const t = setup({
      tokens: { a: "EDIT" },
      getTrip: () => Promise.reject(down),
    });
    const result = await t.load();
    expect(result.trips).toEqual([]);
    expect(result.error).toBe(down);
    expect(t.storage.getItem(tokenKey("a"))).not.toBeNull();
  });
});

describe("issueShareToken", () => {
  it("받은 토큰을 이 기기에 둔다", async () => {
    const storage = new MemoryStorage();
    const token = makeToken({ trip: "a" });
    const issue = vi.fn(() => Promise.resolve(token));
    await expect(
      issueShareToken("a", {
        storage,
        now: Date.now,
        issueOwnerToken: issue,
      }),
    ).resolves.toBe(token);
    expect(storage.getItem(tokenKey("a"))).toBe(token);
  });

  it("이미 있는 보기 토큰은 덮지 않는다", async () => {
    const storage = new MemoryStorage();
    const view = makeToken({ trip: "a", role: "VIEW" });
    storage.setItem(tokenKey("a"), view);
    await issueShareToken("a", {
      storage,
      now: Date.now,
      issueOwnerToken: () => Promise.resolve(makeToken({ trip: "a" })),
    });
    expect(storage.getItem(tokenKey("a"))).toBe(view);
  });
});

describe("otherNames", () => {
  it("나를 뺀 이름을 준다", () => {
    expect(
      otherNames(
        {
          trip: trip("a"),
          participants: [OWNER, MINJI],
          mine: true,
          token: null,
          viewHere: false,
        },
        "p-1",
      ),
    ).toEqual(["민지"]);
  });
});
