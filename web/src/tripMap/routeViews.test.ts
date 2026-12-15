import { describe, expect, it } from "vitest";
import type { Place } from "../api/endpoints";
import type { DroppedPin, KakaoPin } from "../collab/pins";
import type { Route } from "../collab/route";
import { distanceMeters } from "../geo/distance";
import type { LatLng } from "../geo/latLng";
import type { PlaceLookup } from "./pinViews";
import { buildRouteLines, dayLegs } from "./routeViews";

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

  it("고른 Day는 진하게 맨 위에, 다른 Day는 흐리게 그린다", () => {
    const two: Route = {
      ...route,
      days: new Map([
        [1, ["a", "c"]],
        [2, ["d", "c"]],
      ]),
    };
    const lines = buildRouteLines({ route: two, pins, places, focusDay: 1 });
    expect(lines.map((l) => [l.id, l.style.width, l.style.opacity])).toEqual([
      ["day-2", 3, 0.3],
      ["day-1", 4, 1],
    ]);
    expect(lines[0]?.style.color).toBe("#C2410C");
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
