import { describe, expect, it } from "vitest";
import { legTimeKey } from "../collab/legTimes";
import { legKey, type LegTime, type ManualLegTime } from "../trip/travelTime";
import { kakaoLegs, manualOf, resolveLegTime } from "./legTimeViews";
import type { PlanLeg } from "./routeViews";
import type { TravelTimes } from "./travelTimeStore";

const A = { lat: 35.1, lng: 129 };
const B = { lat: 35.11, lng: 129 };
const C = { lat: 35.12, lng: 129 };
const ab: PlanLeg = { fromId: "a", toId: "b", points: { from: A, to: B } };
const bc: PlanLeg = { fromId: "b", toId: "c", points: { from: B, to: C } };
const lost: PlanLeg = { fromId: "c", toId: "x", points: null };

const kakao = (entries: [PlanLeg, LegTime][]): TravelTimes => ({
  mode: "transit",
  // 저장소의 열쇠는 종류와 두 자리다(travelTimeStore.ts).
  times: new Map(
    entries.map(([leg, time]) => [`transit|${legKey(leg.points!)}`, time]),
  ),
  notices: {},
});
const written = (
  entries: [PlanLeg, ManualLegTime][],
): ReadonlyMap<string, ManualLegTime> =>
  new Map(
    entries.map(([leg, time]) => [legTimeKey(leg.fromId, leg.toId), time]),
  );

describe("구간 시간 고르기", () => {
  it("사람이 적은 값이 카카오 값보다 앞선다", () => {
    const manual = written([[ab, { minutes: 25, mode: "taxi" }]]);
    const state = kakao([
      [ab, { kind: "ok", seconds: 600 }],
      [bc, { kind: "ok", seconds: 300 }],
    ]);
    expect(resolveLegTime(manual, state, ab)).toEqual({
      kind: "manual",
      minutes: 25,
      mode: "taxi",
    });
    expect(resolveLegTime(manual, state, bc)).toEqual({
      kind: "ok",
      seconds: 300,
    });
    expect(manualOf(manual, bc)).toBeNull();
  });

  it("위치를 모르는 구간도 사람이 적은 값은 쓴다. 없으면 모르는 구간이다", () => {
    const state = kakao([]);
    expect(resolveLegTime(new Map(), state, lost)).toEqual({ kind: "unknown" });
    expect(
      resolveLegTime(
        written([[lost, { minutes: 5, mode: null }]]),
        state,
        lost,
      ),
    ).toEqual({ kind: "manual", minutes: 5, mode: null });
  });

  it("카카오 값을 쓰지 않는 곳(내보내기)은 적은 값만 본다", () => {
    expect(resolveLegTime(new Map(), null, ab)).toEqual({ kind: "unknown" });
  });

  it("카카오에는 적지 않았고 위치를 아는 구간만 묻는다", () => {
    const manual = written([[ab, { minutes: 25, mode: null }]]);
    expect(kakaoLegs([null, ab, bc, lost], manual)).toEqual([bc.points]);
    expect(kakaoLegs([ab, bc], new Map())).toEqual([ab.points, bc.points]);
  });
});
