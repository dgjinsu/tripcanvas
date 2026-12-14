import { describe, expect, it } from "vitest";
import type { Place } from "../api/endpoints";
import type { DroppedPin, KakaoPin } from "../collab/pins";
import {
  buildPinRows,
  buildPinViews,
  drawablePositions,
  pinLabel,
  placesSettled,
  previewPinId,
  type PlaceLookup,
} from "./pinViews";

const place = (placeId: string, name = "국제시장"): Place => ({
  placeId,
  name,
  category: null,
  address: "부산 중구",
  roadAddress: null,
  phone: null,
  lat: 35.1,
  lng: 129.03,
  placeUrl: null,
});

const kakaoPin = (id: string, placeId: string, name?: string): KakaoPin => ({
  id,
  kind: "kakao",
  kakao: { placeId, query: "국제시장" },
  category: "sight",
  createdBy: "p1",
  createdAt: 1,
  ...(name ? { name } : {}),
});

const droppedPin = (
  id: string,
  position: DroppedPin["position"],
  name?: string,
): DroppedPin => ({
  id,
  kind: "dropped",
  position,
  category: "food",
  createdBy: "p1",
  createdAt: 2,
  ...(name ? { name } : {}),
});

const noRemote = { drags: new Map(), selections: new Map() };

describe("핀 이름", () => {
  it("사람이 쓴 이름, 찾은 이름, 검색어 순서로 쓴다", () => {
    const found = new Map<string, PlaceLookup>([
      ["k1", { status: "found", place: place("k1", "국제시장 본점") }],
    ]);
    expect(pinLabel(kakaoPin("a", "k1", "시장"), found)).toBe("시장");
    expect(pinLabel(kakaoPin("a", "k1"), found)).toBe("국제시장 본점");
    expect(pinLabel(kakaoPin("a", "k2"), found)).toBe("국제시장");
    expect(pinLabel(droppedPin("b", null), found)).toBe("이름 없는 장소");
  });
});

describe("지도에 그릴 핀", () => {
  it("찾은 카카오 핀과 위치 있는 직접 핀만 그리고, 직접 핀만 끌 수 있다", () => {
    const places = new Map<string, PlaceLookup>([
      ["k1", { status: "found", place: place("k1") }],
      ["k2", { status: "missing" }],
    ]);
    const views = buildPinViews({
      pins: [
        kakaoPin("a", "k1"),
        kakaoPin("b", "k2"),
        droppedPin("c", { lat: 35, lng: 129 }),
        droppedPin("d", null),
      ],
      places,
      ...noRemote,
      previews: [],
      canEdit: true,
    });
    expect(views.map((v) => [v.id, v.draggable ?? false])).toEqual([
      ["a", false],
      ["c", true],
    ]);
  });

  it("보기 권한이면 아무것도 끌 수 없다", () => {
    const views = buildPinViews({
      pins: [droppedPin("c", { lat: 35, lng: 129 })],
      places: new Map(),
      ...noRemote,
      previews: [],
      canEdit: false,
    });
    expect(views[0]?.draggable).toBeUndefined();
  });

  it("남이 끄는 직접 핀은 끄는 위치에 흐리게, 카카오 핀의 끌기는 무시한다", () => {
    const places = new Map<string, PlaceLookup>([
      ["k1", { status: "found", place: place("k1") }],
    ]);
    const views = buildPinViews({
      pins: [kakaoPin("a", "k1"), droppedPin("c", { lat: 35, lng: 129 })],
      places,
      drags: new Map([
        ["a", { clientId: 2, position: { lat: 1, lng: 1 }, color: null }],
        ["c", { clientId: 2, position: { lat: 36, lng: 128 }, color: null }],
      ]),
      selections: new Map([["c", "#DB2777"]]),
      previews: [],
      canEdit: true,
    });
    expect(views[0]).toMatchObject({ id: "a", position: { lat: 35.1 } });
    expect(views[0]?.ghost).toBeUndefined();
    expect(views[1]).toMatchObject({
      id: "c",
      position: { lat: 36, lng: 128 },
      ghost: true,
      selectedColor: "#DB2777",
    });
  });

  it("검색 결과는 점선 미리보기로 그리고, 이미 핀이 된 장소는 빼며, 숙소는 알약으로 그린다", () => {
    const places = new Map<string, PlaceLookup>([
      ["k1", { status: "found", place: place("k1") }],
    ]);
    const lodging = { ...kakaoPin("a", "k1"), category: "lodging" as const };
    const views = buildPinViews({
      pins: [lodging],
      places,
      ...noRemote,
      previews: [place("k1"), place("k9", "자갈치시장")],
      canEdit: true,
    });
    expect(views.map((v) => [v.id, v.kind, v.label])).toEqual([
      ["a", "lodging", "국제시장"],
      [previewPinId("k9"), "preview", "자갈치시장"],
    ]);
  });
});

describe("후보 목록과 처음 지도 맞추기", () => {
  it("그릴 수 없는 핀도 목록에 상태와 함께 남는다", () => {
    const places = new Map<string, PlaceLookup>([
      ["k1", { status: "loading" }],
      ["k2", { status: "missing" }],
      ["k3", { status: "error" }],
    ]);
    const rows = buildPinRows(
      [
        kakaoPin("a", "k1"),
        kakaoPin("b", "k2"),
        kakaoPin("c", "k3"),
        droppedPin("d", null),
      ],
      places,
    );
    expect(rows.map((r) => r.located)).toEqual([
      "loading",
      "missing",
      "error",
      "missing",
    ]);
    expect(rows[0]?.placeId).toBe("k1");
    expect(rows[3]?.placeId).toBeNull();
  });

  it("찾는 중인 카카오 핀이 있으면 아직 맞추지 않는다", () => {
    const pins = [kakaoPin("a", "k1"), droppedPin("b", { lat: 35, lng: 129 })];
    expect(placesSettled(pins, new Map())).toBe(false);
    const done = new Map<string, PlaceLookup>([["k1", { status: "missing" }]]);
    expect(placesSettled(pins, done)).toBe(true);
    expect(drawablePositions(pins, done)).toEqual([{ lat: 35, lng: 129 }]);
  });
});
