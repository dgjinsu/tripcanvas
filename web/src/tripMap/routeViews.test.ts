import { describe, expect, it } from "vitest";
import type { Place } from "../api/endpoints";
import type { DroppedPin, KakaoPin } from "../collab/pins";
import type { Route } from "../collab/route";
import { distanceMeters } from "../geo/distance";
import type { LatLng } from "../geo/latLng";
import type { PlaceLookup } from "./pinViews";
import type { Lodging } from "../collab/lodging";
import {
  buildRouteLines,
  dayLegs,
  dayPlan,
  dayPositions,
  planLegs,
  planSegments,
  planSequence,
} from "./routeViews";

const A = { lat: 35.1, lng: 129.0 };
const B = { lat: 35.11, lng: 129.02 };
const C = { lat: 35.13, lng: 129.05 };
const confirmed = { by: "u1", at: 1 };

const dropped = (id: string, position: LatLng | null): DroppedPin => ({
  id,
  kind: "dropped",
  position,
  category: "sight",
  createdBy: "u1",
  createdAt: 1,
  confirmed,
});

const kakao = (id: string, placeId: string): KakaoPin => ({
  id,
  kind: "kakao",
  kakao: { placeId, query: "부산역" },
  category: "transport",
  createdBy: "u1",
  createdAt: 1,
  confirmed,
});

const found = (placeId: string, at: LatLng): [string, PlaceLookup] => [
  placeId,
  {
    status: "found",
    place: {
      placeId,
      name: "부산역",
      category: null,
      address: null,
      roadAddress: null,
      phone: null,
      lat: at.lat,
      lng: at.lng,
      placeUrl: null,
    } satisfies Place,
  },
];

const pins = [
  dropped("a", A),
  kakao("k", "place-1"),
  dropped("lost", null),
  dropped("c", C),
  dropped("d", A),
];
const places = new Map([found("place-1", B)]);
const route: Route = {
  days: new Map([
    [1, ["a", "k", "lost", "c"]],
    [2, ["d"]],
  ]),
  unscheduled: [],
  dayOf: new Map(),
};

describe("동선 연결선", () => {
  it("Day마다 위치를 아는 핀을 순서대로 잇고 점이 하나인 Day는 뺀다", () => {
    const lines = buildRouteLines({ route, pins, places, focusDay: null });
    expect(lines).toEqual([
      {
        id: "day-1",
        path: [A, B, C],
        style: { color: "#2563EB", width: 3, opacity: 0.8 },
      },
    ]);
  });

  it("카카오 핀을 아직 못 찾았으면 건너뛴다", () => {
    const lines = buildRouteLines({
      route,
      pins,
      places: new Map(),
      focusDay: null,
    });
    expect(lines[0]?.path).toEqual([A, C]);
  });

  it("고른 Day의 선만 진하게 그린다", () => {
    const two: Route = {
      ...route,
      days: new Map([
        [1, ["a", "c"]],
        [2, ["d", "c"]],
      ]),
    };
    const lines = buildRouteLines({ route: two, pins, places, focusDay: 1 });
    expect(lines.map((l) => [l.id, l.style.width, l.style.opacity])).toEqual([
      ["day-1", 4, 1],
    ]);
  });

  it("Day의 자리는 시작 숙소, 장소, 끝 숙소 차례이고 모르는 자리는 뺀다", () => {
    expect(dayPositions(route, null, 1, pins, places)).toEqual([A, B, C]);
    expect(dayPositions(route, null, 3, pins, places)).toEqual([]);
  });

  it("남이 끄는 직접 핀은 끄는 위치로 잇는다", () => {
    const lines = buildRouteLines({
      route,
      pins,
      places,
      drags: new Map([["c", { clientId: 2, position: A, color: "#DB2777" }]]),
      focusDay: null,
    });
    expect(lines[0]?.path).toEqual([A, B, A]);
  });
});

describe("구간 거리", () => {
  it("위치를 모르는 핀은 거리를 비우고 앞뒤를 잇는다", () => {
    const { legs, total } = dayLegs(["a", "k", "lost", "c"], pins, places);
    expect(legs[0]).toBeNull();
    expect(legs[1]).toBeCloseTo(distanceMeters(A, B), 6);
    expect(legs[2]).toBeNull();
    expect(legs[3]).toBeCloseTo(distanceMeters(B, C), 6);
    expect(total).toBeCloseTo(distanceMeters(A, B) + distanceMeters(B, C), 6);
  });
});

describe("숙소를 넣은 동선", () => {
  const H = { lat: 35.12, lng: 129.1 };
  const hotel: DroppedPin = {
    id: "h",
    kind: "dropped",
    position: H,
    category: "lodging",
    createdBy: "u1",
    createdAt: 1,
  };
  const all = [...pins, hotel];
  const stay = { pinId: "h", by: "u1", at: 1 };
  /** 2박 모두 h */
  const lodging: Lodging = {
    nightCount: 2,
    nights: new Map([
      [1, stay],
      [2, stay],
    ]),
  };
  const threeDays: Route = {
    days: new Map([
      [1, ["a", "c"]],
      [3, ["d"]],
    ]),
    unscheduled: [],
    dayOf: new Map(),
  };

  it("Day N은 N-1박째 숙소에서 시작해 N박째 숙소에서 끝난다", () => {
    expect(dayPlan(threeDays, lodging, 1)).toEqual({
      start: null,
      stops: ["a", "c"],
      end: "h",
    });
    expect(dayPlan(threeDays, lodging, 3)).toEqual({
      start: "h",
      stops: ["d"],
      end: null,
    });
    expect(dayPlan(threeDays, null, 1).end).toBeNull();
  });

  it("장소가 없는 Day에 같은 숙소가 시작과 끝이면 한 번만 센다", () => {
    const plan = dayPlan(threeDays, lodging, 2);
    expect(plan).toEqual({ start: "h", stops: [], end: "h" });
    expect(planSequence(plan)).toEqual(["h"]);
    expect(planLegs(plan, all, places)).toEqual({
      legs: [],
      end: null,
      total: 0,
    });
  });

  it("선은 숙소를 잇고, 장소 없이 숙소만 있는 Day는 선이 없다", () => {
    const lines = buildRouteLines({
      route: threeDays,
      lodging,
      pins: all,
      places,
      focusDay: null,
    });
    expect(lines.map((l) => [l.id, l.path])).toEqual([
      ["day-1", [A, C, H]],
      ["day-3", [H, A]],
    ]);
  });

  it("장소가 없어도 다른 숙소로 옮기는 Day는 두 숙소를 잇는다", () => {
    const other: DroppedPin = { ...hotel, id: "h2", position: B };
    const moving: Lodging = {
      nightCount: 2,
      nights: new Map([
        [1, stay],
        [2, { ...stay, pinId: "h2" }],
      ]),
    };
    const lines = buildRouteLines({
      route: { days: new Map(), unscheduled: [], dayOf: new Map() },
      lodging: moving,
      pins: [...all, other],
      places,
      focusDay: 2,
    });
    expect(lines.map((l) => [l.id, l.path])).toEqual([["day-2", [H, B]]]);
  });

  it("구간 거리는 시작 숙소에서 첫 장소, 마지막 장소에서 끝 숙소까지 센다", () => {
    const day1 = planLegs(dayPlan(threeDays, lodging, 1), all, places);
    expect(day1.legs[0]).toBeNull();
    expect(day1.legs[1]).toBeCloseTo(distanceMeters(A, C), 6);
    expect(day1.end).toBeCloseTo(distanceMeters(C, H), 6);
    expect(day1.total).toBeCloseTo(
      distanceMeters(A, C) + distanceMeters(C, H),
      6,
    );

    const day3 = planLegs(dayPlan(threeDays, lodging, 3), all, places);
    expect(day3.legs[0]).toBeCloseTo(distanceMeters(H, A), 6);
    expect(day3.end).toBeNull();
  });
});

describe("구간", () => {
  const stay = { ...dropped("stay", C), category: "lodging" as const };
  const all = [...pins, stay];
  const segments = (
    start: string | null,
    stops: string[],
    end: string | null,
  ) => planSegments({ start, stops, end }, all, places);
  const leg = (
    fromId: string,
    toId: string,
    points: { from: LatLng; to: LatLng } | null,
  ) => ({ fromId, toId, points });

  it("이웃한 두 자리마다 구간이 있다. 좌표는 두 자리를 모두 알 때만 있다", () => {
    expect(segments(null, ["a", "k", "c"], null)).toEqual({
      legs: [
        null,
        leg("a", "k", { from: A, to: B }),
        leg("k", "c", { from: B, to: C }),
      ],
      end: null,
    });
    // planLegs는 k에서 c까지 이어서 재지만, 실제로 가는 길이 아니라 묻지 않는다. 사람이 적을 구간은 있다.
    expect(segments(null, ["a", "k", "lost", "c"], null)).toEqual({
      legs: [
        null,
        leg("a", "k", { from: A, to: B }),
        leg("k", "lost", null),
        leg("lost", "c", null),
      ],
      end: null,
    });
  });

  it("시작과 끝 숙소까지의 구간도 넣는다", () => {
    expect(segments("stay", ["a"], "stay")).toEqual({
      legs: [leg("stay", "a", { from: C, to: A })],
      end: leg("a", "stay", { from: A, to: C }),
    });
    expect(segments(null, ["a"], "stay")).toEqual({
      legs: [null],
      end: leg("a", "stay", { from: A, to: C }),
    });
  });

  it("장소 없이 숙소만 옮기는 날은 끝 구간 하나다. 같은 숙소면 구간이 없다", () => {
    expect(segments("stay", [], "a")).toEqual({
      legs: [],
      end: leg("stay", "a", { from: C, to: A }),
    });
    expect(segments("stay", [], "stay")).toEqual({ legs: [], end: null });
    expect(segments(null, [], null)).toEqual({ legs: [], end: null });
  });
});
