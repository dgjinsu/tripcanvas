import { describe, expect, it } from "vitest";
import type { LodgingState } from "../collab/lodging";
import type { DroppedPin, Pin } from "../collab/pins";
import type { Voter } from "../collab/votes";
import { distanceMeters } from "../geo/distance";
import {
  buildLodgingRows,
  DEFAULT_LODGING_RADIUS,
  FAINT_RADIUS_STYLE,
  FOCUS_RADIUS_STYLE,
  lodgingCircles,
  lodgingPick,
  radiusMeters,
  routeCenter,
  sortLodgingRows,
  type LodgingRow,
} from "./lodgingViews";

const pin = (id: string, extra: Partial<DroppedPin> = {}): DroppedPin => ({
  id,
  kind: "dropped",
  position: { lat: 35.15, lng: 129.1 },
  category: "lodging",
  createdBy: "u1",
  createdAt: 1,
  name: id,
  ...extra,
});

const confirmed = { by: "u1", at: 1 };
const voters = (...ids: string[]): Voter[] =>
  ids.map((participantId) => ({ participantId, at: 1 }));

describe("동선 중심", () => {
  it("확정한 장소(숙소 빼고)들의 위도·경도 평균이다", () => {
    const pins: Pin[] = [
      pin("a", {
        category: "sight",
        confirmed,
        position: { lat: 35, lng: 129 },
      }),
      pin("b", {
        category: "food",
        confirmed,
        position: { lat: 35.2, lng: 129.2 },
      }),
      pin("c", { category: "food", position: { lat: 40, lng: 130 } }),
      pin("d", { category: "food", confirmed, position: null }),
      pin("h"),
    ];
    const center = routeCenter(pins, new Map());
    expect(center?.lat).toBeCloseTo(35.1, 9);
    expect(center?.lng).toBeCloseTo(129.1, 9);
  });

  it("확정한 장소가 없으면 null이다", () => {
    expect(routeCenter([pin("h")], new Map())).toBeNull();
  });
});

describe("비교표 줄", () => {
  const center = { lat: 35.1, lng: 129.1 };
  const pins: Pin[] = [
    pin("far", { position: { lat: 35.3, lng: 129.1 }, pricePerNight: 190_000 }),
    pin("near", { position: { lat: 35.11, lng: 129.1 } }),
    pin("lost", { position: null, pricePerNight: 60_000, memo: "4인실" }),
    pin("cafe", { category: "cafe" }),
  ];
  const votes = new Map([
    ["near", voters("u1", "u2")],
    ["lost", voters("u3")],
  ]);
  const states = new Map<string, LodgingState>([
    ["far", { status: "confirmed", nights: [1] }],
  ]);
  const rows = buildLodgingRows({
    pins,
    places: new Map(),
    votes,
    states,
    center,
  });

  it("숙소 핀만 문서 순서로 만들고 상태와 거리를 채운다", () => {
    expect(rows.map((r) => r.id)).toEqual(["far", "near", "lost"]);
    expect(rows[0]).toMatchObject({
      price: 190_000,
      state: { status: "confirmed", nights: [1] },
    });
    expect(rows[1]?.centerDistance).toBeCloseTo(
      distanceMeters(center, { lat: 35.11, lng: 129.1 }),
      6,
    );
    expect(rows[2]).toMatchObject({
      centerDistance: null,
      position: null,
      located: "missing",
      memo: "4인실",
      voters: ["u3"],
      state: { status: "candidate" },
    });
  });

  it("투표순, 가격순, 동선 가까운 순으로 늘어놓고 값이 없으면 맨 뒤다", () => {
    const ids = (sort: Parameters<typeof sortLodgingRows>[1]) =>
      sortLodgingRows(rows, sort).map((r) => r.id);
    expect(ids("votes")).toEqual(["near", "lost", "far"]);
    expect(ids("price")).toEqual(["lost", "far", "near"]);
    expect(ids("distance")).toEqual(["near", "far", "lost"]);
  });

  it("정하지 않은 후보 중 득표 1위가 하나면 안내하고, 같으면 동점이다", () => {
    expect(lodgingPick(rows)).toMatchObject({
      kind: "leader",
      row: { id: "near" },
    });
    const tied = rows.map((r) =>
      r.id === "lost" ? { ...r, voters: ["u3", "u4"] } : r,
    );
    expect(lodgingPick(tied)).toMatchObject({ kind: "tie" });
    expect(lodgingPick(rows.map((r) => ({ ...r, voters: [] })))).toBeNull();
  });
});

describe("숙소 반경", () => {
  // 위도 0.001도는 약 111m다.
  const lodgingAt = { lat: 35.15, lng: 129.1 };
  const place = (id: string, dLat: number, extra: Partial<DroppedPin> = {}) =>
    pin(id, {
      category: "sight",
      confirmed,
      position: { lat: lodgingAt.lat + dLat, lng: lodgingAt.lng },
      ...extra,
    });
  const pins: Pin[] = [
    pin("stay", { position: lodgingAt }),
    pin("lost", { position: null }),
    place("p500", 0.0045),
    place("p1000", -0.009),
    place("p1400", 0.0126),
    place("p3000", 0.027),
    // 확정이 아닌 장소, 위치를 모르는 장소, 다른 숙소는 세지 않는다.
    place("candidate", 0.001, { confirmed: undefined }),
    place("nowhere", 0, { position: null }),
    pin("other-stay", { position: { lat: 35.151, lng: 129.1 } }),
  ];
  const rowsFor = (minutes: 10 | 15 | 20) =>
    buildLodgingRows({
      pins,
      places: new Map(),
      votes: new Map(),
      states: new Map(),
      center: null,
      radius: radiusMeters(minutes),
    });

  it("걸어서 10·15·20분은 직선 800m·1.2km·1.6km다", () => {
    expect([10, 15, 20].map((m) => radiusMeters(m as 10 | 15 | 20))).toEqual([
      800, 1200, 1600,
    ]);
    expect(DEFAULT_LODGING_RADIUS).toEqual({
      on: true,
      minutes: 15,
      show: "all",
    });
  });

  it("반경 안에 드는 확정 장소만 센다", () => {
    expect(rowsFor(10)[0]?.nearbyCount).toBe(1);
    expect(rowsFor(15)[0]?.nearbyCount).toBe(2);
    expect(rowsFor(20)[0]?.nearbyCount).toBe(3);
  });

  it("숙소 위치를 모르거나 확정한 장소가 없으면 세지 않는다", () => {
    expect(rowsFor(15)[1]?.nearbyCount).toBeNull();
    const [row] = buildLodgingRows({
      pins: [pin("stay")],
      places: new Map(),
      votes: new Map(),
      states: new Map(),
      center: null,
    });
    expect(row?.nearbyCount).toBeNull();
  });

  describe("지도 원", () => {
    const row = (id: string, extra: Partial<LodgingRow> = {}): LodgingRow => ({
      ...rowsFor(15)[0]!,
      id,
      ...extra,
    });
    const rows = [
      row("a"),
      row("b", { position: { lat: 35.2, lng: 129.2 } }),
      row("out", { state: { status: "rejected" } }),
      row("lost", { position: null }),
    ];

    it("모두면 위치를 아는 숙소에 옅게 그리고 탈락은 뺀다. 고른 숙소는 진하다", () => {
      const circles = lodgingCircles(rows, DEFAULT_LODGING_RADIUS, "b");
      expect(circles.map((c) => [c.id, c.radius, c.style])).toEqual([
        ["a", 1200, FAINT_RADIUS_STYLE],
        ["b", 1200, FOCUS_RADIUS_STYLE],
      ]);
      expect(circles[1]?.center).toEqual({ lat: 35.2, lng: 129.2 });
    });

    it("탈락한 숙소도 고르면 그린다", () => {
      const ids = lodgingCircles(rows, DEFAULT_LODGING_RADIUS, "out").map(
        (c) => c.id,
      );
      expect(ids).toEqual(["a", "b", "out"]);
    });

    it("고른 숙소만이면 그 숙소 하나만, 고른 것이 없으면 그리지 않는다", () => {
      const one = { ...DEFAULT_LODGING_RADIUS, show: "one" as const };
      expect(lodgingCircles(rows, one, "a").map((c) => c.id)).toEqual(["a"]);
      expect(lodgingCircles(rows, one, null)).toEqual([]);
      expect(lodgingCircles(rows, one, "lost")).toEqual([]);
    });

    it("끄면 그리지 않고, 걸음을 바꾸면 반지름이 바뀐다", () => {
      const off = { ...DEFAULT_LODGING_RADIUS, on: false };
      expect(lodgingCircles(rows, off, "a")).toEqual([]);
      const far = { ...DEFAULT_LODGING_RADIUS, minutes: 20 as const };
      expect(lodgingCircles(rows, far, null)[0]?.radius).toBe(1600);
    });
  });
});
