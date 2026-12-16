import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";
import type { TravelMode, TravelTime } from "../api/endpoints";
import type { LatLng } from "../geo/latLng";
import { legKey, type TravelLeg } from "../trip/travelTime";
import { createTravelTimeStore, legTime } from "./travelTimeStore";

const leg = (n: number): TravelLeg => ({
  from: { lat: 35 + n / 100, lng: 129 },
  to: { lat: 35 + (n + 1) / 100, lng: 129 },
});
const legs = (count: number) => Array.from({ length: count }, (_, n) => leg(n));
const answer = (seconds: number): TravelTime => ({
  status: "OK",
  seconds,
  meters: 100,
  transfers: 0,
});
const apiError = (status: number, code: string) =>
  new ApiError(status, code, code);

/** 답을 손으로 주는 서버 */
function setup() {
  const calls: {
    mode: TravelMode;
    from: LatLng;
    resolve: (value: TravelTime) => void;
    reject: (error: unknown) => void;
  }[] = [];
  const store = createTravelTimeStore(
    (mode, from) =>
      new Promise((resolve, reject) => {
        calls.push({ mode, from, resolve, reject });
      }),
  );
  const kinds = (count: number) =>
    legs(count).map((l) => legTime(store.getSnapshot(), l).kind);
  const settle = () => new Promise((done) => setTimeout(done));
  return { store, calls, kinds, settle };
}

describe("이동 시간 저장소", () => {
  it("눌러야 부르고, 한 번에 3개까지만 부른다", async () => {
    const { store, calls, kinds, settle } = setup();
    expect(kinds(5)).toEqual(Array(5).fill("unknown"));
    store.setMode("walk");
    store.setMode("transit");
    expect(calls).toHaveLength(0);

    store.request(legs(5));
    expect(calls).toHaveLength(3);
    expect(kinds(5)).toEqual(Array(5).fill("loading"));

    calls[1]!.resolve(answer(600));
    await settle();
    expect(calls).toHaveLength(4);
    expect(calls[3]!.from).toEqual(leg(3).from);
    expect(legTime(store.getSnapshot(), leg(1))).toEqual({
      kind: "ok",
      seconds: 600,
    });
  });

  it("부르는 중이거나 이미 아는 구간은 다시 부르지 않는다", async () => {
    const { store, calls, settle } = setup();
    store.request([leg(0), leg(0)]);
    store.request([leg(0)]);
    expect(calls).toHaveLength(1);
    calls[0]!.resolve({ ...answer(0), status: "NO_ROUTE", seconds: null });
    await settle();
    store.request([leg(0)]);
    expect(calls).toHaveLength(1);
  });

  it("좌표가 같은 구간은 부르지 않고 같은 곳으로 본다", () => {
    const { store, calls } = setup();
    const here = { from: leg(0).from, to: { ...leg(0).from } };
    store.request([here]);
    expect(calls).toHaveLength(0);
    expect(legTime(store.getSnapshot(), here).kind).toBe("same");
  });

  it("종류마다 값이 따로다. 바꿔도 부르지 않는다", async () => {
    const { store, calls, kinds, settle } = setup();
    store.request([leg(0)]);
    calls[0]!.resolve(answer(600));
    await settle();
    store.setMode("walk");
    expect(kinds(1)).toEqual(["unknown"]);
    expect(calls).toHaveLength(1);
    store.request([leg(0)]);
    expect(calls[1]!.mode).toBe("walk");
    store.setMode("transit");
    expect(kinds(1)).toEqual(["ok"]);
  });

  it("한 구간만 실패하면 나머지는 이어 부르고, 다시 누르면 그 구간만 부른다", async () => {
    const { store, calls, kinds, settle } = setup();
    store.request(legs(4));
    calls[0]!.reject(apiError(502, "KAKAO_UNAVAILABLE"));
    await settle();
    expect(kinds(4)).toEqual(["failed", "loading", "loading", "loading"]);
    expect(store.getSnapshot().notices).toEqual({});
    for (const call of calls.slice(1)) {
      call.resolve(answer(60));
    }
    await settle();
    store.request(legs(4));
    expect(calls).toHaveLength(5);
    expect(calls[4]!.from).toEqual(leg(0).from);
  });

  it("하루 한도에 걸리면 그 종류만 멈추고 안내한다. 받은 값은 남는다", async () => {
    const { store, calls, kinds, settle } = setup();
    store.request(legs(6));
    calls[0]!.resolve(answer(60));
    await settle();
    calls[1]!.reject(apiError(429, "ROUTE_QUOTA_EXCEEDED"));
    await settle();
    // 이미 보낸 두 구간은 답을 기다린다. 줄에 있던 구간은 부르지 않는다.
    expect(calls).toHaveLength(4);
    expect(kinds(6)).toEqual([
      "ok",
      "unknown",
      "loading",
      "loading",
      "unknown",
      "unknown",
    ]);
    expect(store.getSnapshot().notices).toEqual({
      transit: "오늘은 이동 시간을 더 볼 수 없어요. 내일 다시 볼 수 있어요.",
    });

    // 다시 누르면 안내를 지우고 물어본다. 자정이 지났을 수 있다.
    store.request([leg(1)]);
    expect(store.getSnapshot().notices).toEqual({});
    expect(calls).toHaveLength(5);
  });

  it("호출 제한에 걸리면 종류와 상관없이 줄을 비운다", async () => {
    const { store, calls, kinds, settle } = setup();
    store.request(legs(5));
    calls[0]!.reject(apiError(429, "TOO_MANY_REQUESTS"));
    await settle();
    expect(calls).toHaveLength(3);
    expect(kinds(5)).toEqual([
      "failed",
      "loading",
      "loading",
      "unknown",
      "unknown",
    ]);
    expect(store.getSnapshot().notices.transit).toContain("요청이 너무 많아요");
  });

  it("사라진 구간은 줄에서 빼고, 이미 보낸 구간의 늦은 답은 남긴다", async () => {
    const { store, calls, kinds, settle } = setup();
    store.request(legs(6));
    store.keepWaiting(new Set([legKey(leg(5))]));
    expect(kinds(6)).toEqual([
      "loading",
      "loading",
      "loading",
      "unknown",
      "unknown",
      "loading",
    ]);
    for (const call of [...calls]) {
      call.resolve(answer(60));
    }
    await settle();
    expect(calls).toHaveLength(4);
    expect(calls[3]!.from).toEqual(leg(5).from);
    expect(kinds(3)).toEqual(["ok", "ok", "ok"]);
  });

  it("뺄 구간이 없으면 알리지 않는다", () => {
    const { store } = setup();
    store.request(legs(2));
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    store.keepWaiting(new Set());
    expect(listener).not.toHaveBeenCalled();
    stop();
    store.setMode("walk");
    expect(listener).not.toHaveBeenCalled();
  });
});
