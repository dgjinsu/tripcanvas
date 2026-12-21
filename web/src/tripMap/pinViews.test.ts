import { describe, expect, it } from "vitest";
import type { Place } from "../api/endpoints";
import type { DroppedPin, KakaoPin } from "../collab/pins";
import type { Lodging, LodgingState } from "../collab/lodging";
import type { Route } from "../collab/route";
import type { Voter } from "../collab/votes";
import {
  buildCandidateRows,
  buildPinRows,
  buildPinViews,
  buildRowsFor,
  CENTER_PIN_ID,
  drawablePositions,
  findTie,
  pinLabel,
  canFitEarly,
  placesSettled,
  previewPinId,
  watchedPins,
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

  it("찾을 카카오 핀이 많고 절반 넘게 자리를 알면 다 찾기 전에 먼저 맞춘다", () => {
    const kakao = Array.from({ length: 60 }, (_, i) =>
      kakaoPin(`k${i}`, `${i}`),
    );
    const found = (count: number) =>
      new Map<string, PlaceLookup>(
        kakao
          .slice(0, count)
          .map((_, i) => [`${i}`, { status: "found", place: place(`${i}`) }]),
      );
    expect(canFitEarly(kakao, found(29))).toBe(false);
    expect(canFitEarly(kakao, found(30))).toBe(true);
    // 20개보다 적게 남으면 금방 끝나니 기다린다. 작은 여행은 지도가 한 번만 움직인다.
    expect(canFitEarly(kakao, found(41))).toBe(false);
    expect(canFitEarly(kakao.slice(0, 19), new Map())).toBe(false);

    const dropped = Array.from({ length: 20 }, (_, i) =>
      droppedPin(`d${i}`, { lat: 35, lng: 129 }),
    );
    expect(canFitEarly([...dropped, ...kakao.slice(0, 20)], new Map())).toBe(
      true,
    );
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

  describe("Day를 고르면(결정 0071)", () => {
    const shown = (
      focusDay: number | null,
      extra: Partial<Parameters<typeof buildPinViews>[0]> = {},
    ) =>
      buildPinViews({
        pins,
        places: new Map(),
        ...noRemote,
        previews: [],
        canEdit: false,
        votes,
        route,
        focusDay,
        ...extra,
      }).map((v) => v.id);

    it("그 Day의 장소만 그린다", () => {
      expect(shown(null)).toEqual(["a", "b", "c", "d", "e"]);
      expect(shown(2)).toEqual(["d"]);
    });

    it("그 Day가 비었으면 어느 Day에도 들지 않은 핀을 그린다", () => {
      expect(shown(1)).toEqual(["a", "b", "c", "e"]);
    });

    it("아직 정하지 않은 자리만 있는 Day도 빈 Day로 본다", () => {
      const slot: DroppedPin = {
        ...droppedPin("s", null),
        confirmed,
        slot: { title: "점심", picks: ["a"], choice: null },
      };
      const withSlot: Route = {
        days: new Map([
          [1, ["s"]],
          [2, ["d"]],
        ]),
        unscheduled: ["e"],
        dayOf: new Map([
          ["s", 1],
          ["d", 2],
        ]),
      };
      expect(shown(1, { pins: [...pins, slot], route: withSlot })).toEqual([
        "a",
        "b",
        "c",
        "e",
      ]);
    });

    it("위치를 찾지 못한 장소만 있는 Day도 빈 Day로 본다. 찾는 중이면 기다린다", () => {
      const lost: KakaoPin = {
        ...kakaoPin("k", "place-k"),
        confirmed,
      };
      const withLost = {
        pins: [...pins, lost],
        route: {
          ...route,
          days: new Map([...route.days, [1, ["k"]]]),
          dayOf: new Map([...route.dayOf, ["k", 1]]),
        },
      };
      const placesOf = (status: "missing" | "loading") =>
        new Map([["place-k", { status }]]);
      expect(shown(1, { ...withLost, places: placesOf("missing") })).toEqual([
        "a",
        "b",
        "c",
        "e",
      ]);
      expect(shown(1, { ...withLost, places: placesOf("loading") })).toEqual(
        [],
      );
    });

    it("지금 보고 있는 핀은 남기고, 연 카드의 핀에 이름표를 보인다", () => {
      expect(shown(2, { keep: new Set(["b"]) })).toEqual(["b", "d"]);
      const open = buildPinViews({
        pins,
        places: new Map(),
        ...noRemote,
        previews: [],
        canEdit: false,
        openId: "b",
      }).filter((v) => v.open);
      expect(open.map((v) => v.id)).toEqual(["b"]);
    });

    it("보고 있는 핀은 연 카드, 펼친 자리의 후보, 숙소 비교의 숙소, 따라가는 사람이 연 핀이다", () => {
      const slot: DroppedPin = {
        ...droppedPin("s", null),
        slot: { title: "점심", picks: ["a", "c"], choice: null },
      };
      const hotel: DroppedPin = {
        ...droppedPin("h", SEOUL),
        category: "lodging",
      };
      const base = {
        pins: [...pins, slot, hotel],
        openId: null,
        dragId: null,
        slotId: null,
        lodging: false,
        leaderPins: [],
      };
      expect([...watchedPins(base)]).toEqual([]);
      expect([...watchedPins({ ...base, openId: "b" })]).toEqual(["b"]);
      expect([...watchedPins({ ...base, slotId: "s" })]).toEqual(["a", "c"]);
      expect([...watchedPins({ ...base, lodging: true })]).toEqual(["h"]);
      expect([...watchedPins({ ...base, dragId: "c" })]).toEqual(["c"]);
      expect([...watchedPins({ ...base, leaderPins: ["d"] })]).toEqual(["d"]);
    });
  });

  it("전체와 후보 탭에서는 후보만 묶어도 된다고 적는다. 보고 있는 핀, 연 카드, 남이 끄는 핀은 빼고, Day를 고르면 묶지 않는다(결정 0074)", () => {
    const clusterable = (
      extra: Partial<Parameters<typeof buildPinViews>[0]> = {},
    ) =>
      buildPinViews({
        pins,
        places: new Map(),
        ...noRemote,
        previews: [place("k-new", "새 장소")],
        canEdit: true,
        votes,
        route,
        ...extra,
      })
        .filter((v) => v.clusterable)
        .map((v) => v.id);
    expect(clusterable()).toEqual(["a", "b", "c"]);
    expect(clusterable({ keep: new Set(["a"]), openId: "b" })).toEqual(["c"]);
    expect(
      clusterable({
        drags: new Map([["c", { clientId: 7, position: SEOUL, color: null }]]),
      }),
    ).toEqual(["a", "b"]);
    expect(clusterable({ focusDay: 1 })).toEqual([]);
  });

  it("buildPinRows는 표와 상태를 함께 담는다", () => {
    const rows = buildPinRows(pins, new Map(), votes);
    expect(rows.find((r) => r.id === "c")).toMatchObject({
      status: "candidate",
      voters: ["u1", "u2"],
    });
  });
});

describe("숙소 핀(F-13)", () => {
  const hotel = (id: string, extra: Partial<DroppedPin> = {}): DroppedPin => ({
    id,
    kind: "dropped",
    position: { lat: 35.15, lng: 129.11 },
    category: "lodging",
    createdBy: "p1",
    createdAt: 3,
    name: id,
    ...extra,
  });
  const stay = (pinId: string) => ({ pinId, by: "p1", at: 1 });
  const lodging: Lodging = {
    nightCount: 2,
    nights: new Map([
      [1, stay("h1")],
      [2, stay("h2")],
    ]),
  };
  const states = new Map<string, LodgingState>([
    ["h1", { status: "confirmed", nights: [1] }],
    ["h2", { status: "confirmed", nights: [2] }],
    ["h3", { status: "rejected" }],
    ["h4", { status: "candidate" }],
  ]);
  const pins = [
    hotel("h1"),
    hotel("h2"),
    hotel("h3", { pricePerNight: 90_000 }),
    hotel("h4", { pricePerNight: 140_000 }),
    droppedPin("d1", { lat: 35.1, lng: 129.0 }, "자갈치시장"),
  ];
  const votes = new Map<string, Voter[]>([
    ["h4", [{ participantId: "p1", at: 1 }]],
    ["h1", [{ participantId: "p2", at: 1 }]],
  ]);
  const looks = (input: Partial<Parameters<typeof buildPinViews>[0]> = {}) =>
    buildPinViews({
      pins,
      places: new Map(),
      ...noRemote,
      previews: [],
      canEdit: true,
      votes,
      lodging,
      lodgingStates: states,
      ...input,
    }).map((v) => [v.id, v.kind, v.label, v.rejected ?? false]);

  it("확정과 탈락과 후보를 나누고, 후보 이름표에는 가격과 표를 붙인다", () => {
    expect(looks()).toEqual([
      ["h1", "stay", "h1", false],
      ["h2", "stay", "h2", false],
      ["h3", "lodging", "h3 · 9만 원", true],
      ["h4", "lodging", "h4 · 14만 원 · 1표", false],
      ["d1", "candidate", "자갈치시장", false],
    ]);
  });

  it("숙소 후보와 탈락은 묶어도 되고, 정한 숙소는 묶지 않는다(결정 0074)", () => {
    const views = buildPinViews({
      pins,
      places: new Map(),
      ...noRemote,
      previews: [],
      canEdit: true,
      lodging,
      lodgingStates: states,
    });
    expect(views.filter((v) => v.clusterable).map((v) => v.id)).toEqual([
      "h3",
      "h4",
      "d1",
    ]);
  });

  it("고른 Day의 시작과 끝 숙소만 그린다. 숙소만 보기면 Day와 상관없이 모두 그린다", () => {
    const ids = (input: Parameters<typeof looks>[0]) =>
      looks(input).map(([id]) => id);
    expect(ids({ focusDay: 1 })).toEqual(["h1"]);
    expect(ids({ focusDay: 2 })).toEqual(["h1", "h2"]);
    expect(ids({ focusDay: 1, onlyLodging: true })).toEqual([
      "h1",
      "h2",
      "h3",
      "h4",
    ]);
  });

  it("숙소만 보기면 숙소 핀만 그리고, 동선 중심은 누를 수 없는 점으로 더한다", () => {
    const center = { lat: 35.12, lng: 129.05 };
    const views = buildPinViews({
      pins,
      places: new Map(),
      ...noRemote,
      previews: [],
      canEdit: true,
      lodgingStates: states,
      onlyLodging: true,
      center,
    });
    expect(views.map((v) => v.id)).toEqual([
      "h1",
      "h2",
      "h3",
      "h4",
      CENTER_PIN_ID,
    ]);
    expect(views.at(-1)).toMatchObject({ kind: "center", position: center });
  });

  it("후보 목록은 확정한 숙소를 빼고 탈락한 숙소는 남긴다", () => {
    const rows = buildCandidateRows(pins, new Map(), votes, states);
    expect(rows.map((r) => r.id)).toEqual(["h4", "h3", "d1"]);
    expect(
      buildRowsFor(["h1"], pins, new Map(), votes, states)[0]?.status,
    ).toBe("confirmed");
  });
});
