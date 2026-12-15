import { describe, expect, it } from "vitest";
import type { LodgingState } from "../collab/lodging";
import type { DroppedPin, Pin } from "../collab/pins";
import type { Voter } from "../collab/votes";
import { distanceMeters } from "../geo/distance";
import {
  buildLodgingRows,
  lodgingPick,
  routeCenter,
  sortLodgingRows,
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
