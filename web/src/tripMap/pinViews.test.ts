import { describe, expect, it } from "vitest";
import type { Place } from "../api/endpoints";
import type { DroppedPin, KakaoPin } from "../collab/pins";
import type { Route } from "../collab/route";
import type { Voter } from "../collab/votes";
import {
  buildCandidateRows,
  buildPinRows,
  buildPinViews,
  buildRowsFor,
  drawablePositions,
  findTie,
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

const SEOUL = { lat: 37.5, lng: 127 };
const votesOf = (entries: Record<string, string[]>) =>
  new Map<string, Voter[]>(
    Object.entries(entries).map(([pinId, ids]) => [
      pinId,
      ids.map((participantId, i) => ({ participantId, at: i })),
    ]),
  );
const confirmed = { by: "u1", at: 1 };

describe("투표와 확정", () => {
  const pins = [
    droppedPin("a", SEOUL, "흰여울문화마을"),
    droppedPin("b", SEOUL, "국제시장"),
    droppedPin("c", SEOUL, "민락회센터"),
    { ...droppedPin("d", SEOUL, "부산역"), confirmed },
    { ...droppedPin("e", SEOUL, "광안리"), confirmed },
  ];
  const votes = votesOf({ a: ["u1"], b: ["u2", "u3"], c: ["u1", "u2"] });
  const route: Route = {
    days: new Map([[2, ["d"]]]),
    unscheduled: ["e"],
    dayOf: new Map([["d", 2]]),
  };

  it("후보 목록은 확정 핀을 빼고 득표순이다. 표가 같으면 문서 순서다", () => {
    const rows = buildCandidateRows(pins, new Map(), votes);
    expect(rows.map((r) => [r.id, r.voters.length])).toEqual([
      ["b", 2],
      ["c", 2],
      ["a", 1],
    ]);
  });

  it("득표 1위가 둘 이상이면 동점이다. 표가 없으면 동점이 아니다", () => {
    const rows = buildCandidateRows(pins, new Map(), votes);
    expect(findTie(rows).map((r) => r.id)).toEqual(["b", "c"]);
    expect(findTie(rows.slice(1))).toEqual([]);
    expect(findTie(buildCandidateRows(pins, new Map(), new Map()))).toEqual([]);
  });

  it("확정 핀의 줄은 주어진 순서이고 없는 핀은 건너뛴다", () => {
    expect(
      buildRowsFor(["e", "gone", "d"], pins, new Map(), votes).map((r) => [
        r.id,
        r.status,
      ]),
    ).toEqual([
      ["e", "confirmed"],
      ["d", "confirmed"],
    ]);
  });

  it("지도에서 후보는 표 수를 붙이고, 확정 핀은 Day 색 번호나 체크로 그린다", () => {
    const views = buildPinViews({
      pins,
      places: new Map(),
      ...noRemote,
      previews: [],
      canEdit: false,
      votes,
      route,
    });
    const byId = new Map(views.map((v) => [v.id, v]));
    expect(byId.get("b")).toMatchObject({
      kind: "candidate",
      label: "국제시장 · 2표",
    });
    expect(byId.get("d")).toMatchObject({
      kind: "stop",
      dayColor: "#C2410C",
      number: 1,
      label: "부산역",
    });
    expect(byId.get("e")).toMatchObject({ kind: "confirmed", label: "광안리" });
    expect(byId.get("e")?.dayColor).toBeUndefined();
  });

  it("Day를 고르면 다른 Day의 동선 핀만 흐리게 그린다", () => {
    const input = {
      pins,
      places: new Map(),
      ...noRemote,
      previews: [],
      canEdit: false,
      votes,
      route,
    };
    const dimmedOf = (focusDay: number | null) =>
      buildPinViews({ ...input, focusDay })
        .filter((v) => v.dimmed)
        .map((v) => v.id);
    expect(dimmedOf(null)).toEqual([]);
    expect(dimmedOf(2)).toEqual([]);
    expect(dimmedOf(1)).toEqual(["d"]);
  });

  it("buildPinRows는 표와 상태를 함께 담는다", () => {
    const rows = buildPinRows(pins, new Map(), votes);
    expect(rows.find((r) => r.id === "c")).toMatchObject({
      status: "candidate",
      voters: ["u1", "u2"],
    });
  });
});
