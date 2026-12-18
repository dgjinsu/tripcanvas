import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { RecapDay, Trip } from "../api/endpoints";
import { confirmLodging, readLodging } from "../collab/lodging";
import { createDroppedPin, createKakaoPin } from "../collab/pins";
import { confirmPin, readRoute } from "../collab/route";
import { readDayStarts, setPinArriveAt } from "../collab/schedule";
import { chooseForSlot, createSlot, readTripPins } from "../collab/slots";
import { vote } from "../collab/votes";
import { buildItinerary } from "../export/itinerary";
import { dayCount } from "../trip/days";
import {
  buildRecap,
  defaultPicks,
  photoPlaces,
  recapDayHeading,
  recapMapLines,
  recapPlaceLink,
  visitedPinIds,
} from "./recap";

// 여행 기록(결정 0082). 문서를 실제로 채우고 내보내기와 같은 일정으로 기록을 만든다.

const trip: Trip = {
  id: "t-1",
  title: "부산 2박 3일",
  startDate: "2027-03-14",
  endDate: "2027-03-16",
  region: "부산",
};
const ORIGIN = Symbol("test");

const ctx = (id: string) => ({
  participantId: "minji",
  origin: ORIGIN,
  now: () => 100,
  newId: () => id,
});

function filled() {
  const doc = new Y.Doc();
  createDroppedPin(
    doc,
    { position: { lat: 35.1587, lng: 129.1604 }, name: "해운대 바다" },
    ctx("a"),
  );
  confirmPin(doc, "a", 1, ctx("a"));
  setPinArriveAt(doc, "a", 10 * 60 + 30, ORIGIN);
  (doc.getMap("pins").get("a") as Y.Map<unknown>).set("memo", "물이 차요");
  createKakaoPin(
    doc,
    { placeId: "123", query: "부산 돼지국밥 골목" },
    ctx("b"),
  );
  confirmPin(doc, "b", 1, ctx("b"));
  createKakaoPin(
    doc,
    { placeId: "77", query: "파도호텔", category: "lodging" },
    ctx("h"),
  );
  confirmLodging(doc, "h", [1], ctx("h"));
  createSlot(doc, { title: "저녁 밥집", day: 1 }, ctx("s"));
  createDroppedPin(
    doc,
    { position: { lat: 35.2, lng: 129.0 }, name: "후보만" },
    ctx("c"),
  );
  vote(doc, "c", "minji", ORIGIN);
  return doc;
}

function itineraryOf(doc: Y.Doc) {
  const total = dayCount(trip.startDate, trip.endDate);
  return buildItinerary({
    trip,
    pins: readTripPins(doc),
    route: readRoute(doc, total),
    lodging: readLodging(doc, total),
    dayStarts: readDayStarts(doc, total),
  });
}

describe("buildRecap", () => {
  it("간 곳과 묵은 곳을 사람이 쓴 값으로만 넣는다. 정할 자리, 후보, 빈 Day는 뺀다", () => {
    const doc = filled();
    const content = buildRecap({
      itinerary: itineraryOf(doc),
      pins: readTripPins(doc),
      photos: new Map(),
      picked: new Set(),
      people: null,
    });

    expect(content).toEqual({
      people: null,
      days: [
        {
          number: 1,
          stops: [
            {
              name: "해운대 바다",
              kakaoPlaceId: null,
              lat: 35.1587,
              lng: 129.1604,
              visit: "10:30",
              memo: "물이 차요",
              photoIds: [],
            },
            {
              // 사람이 이름을 적지 않은 카카오 핀은 찾은 말이다. 앞의 여행 지역은 뗀다(결정 0065)
              name: "돼지국밥 골목",
              kakaoPlaceId: "123",
              lat: null,
              lng: null,
              visit: null,
              memo: null,
              photoIds: [],
            },
          ],
          night: {
            name: "파도호텔",
            kakaoPlaceId: "77",
            lat: null,
            lng: null,
          },
        },
      ],
    });
  });

  it("고른 사진만 그 사진이 처음 나온 곳에 붙인다. 12장을 넘기지 않는다", () => {
    const doc = filled();
    const many = Array.from({ length: 20 }, (_, i) => `p${i}`);
    const content = buildRecap({
      itinerary: itineraryOf(doc),
      pins: readTripPins(doc),
      photos: new Map([
        ["a", ["p0", "p1", "x"]],
        ["b", ["p1", ...many]],
      ]),
      picked: new Set(many),
      people: null,
    });

    const [first, second] = content.days[0]!.stops;
    expect(first!.photoIds).toEqual(["p0", "p1"]);
    expect(second!.photoIds).toHaveLength(10);
    expect(second!.photoIds).not.toContain("p1");
  });

  it("참여자 이름은 넘길 때만 넣는다. 긴 이름과 메모는 서버의 글자 수로 자른다", () => {
    const doc = filled();
    (doc.getMap("pins").get("a") as Y.Map<unknown>).set(
      "memo",
      "가".repeat(600),
    );
    const content = buildRecap({
      itinerary: itineraryOf(doc),
      pins: readTripPins(doc),
      photos: new Map(),
      picked: new Set(),
      people: ["진수", " ", "민지"],
    });

    expect(content.people).toEqual(["진수", "민지"]);
    expect(Array.from(content.days[0]!.stops[0]!.memo!)).toHaveLength(500);
  });

  it("숫자가 아닌 카카오 장소 id는 보내지 않는다", () => {
    const doc = new Y.Doc();
    createKakaoPin(doc, { placeId: "abc", query: "광안리" }, ctx("k"));
    confirmPin(doc, "k", 2, ctx("k"));

    const content = buildRecap({
      itinerary: itineraryOf(doc),
      pins: readTripPins(doc),
      photos: new Map(),
      picked: new Set(),
      people: null,
    });

    expect(content.days).toHaveLength(1);
    expect(content.days[0]!.number).toBe(2);
    expect(content.days[0]!.stops[0]!.kakaoPlaceId).toBeNull();
  });
});

describe("사진 고르기", () => {
  it("간 곳의 핀 id만 페이지를 찾는다. 같은 사진은 처음 나온 곳에만 둔다", () => {
    const doc = filled();
    const itinerary = itineraryOf(doc);

    expect(visitedPinIds(itinerary, readTripPins(doc))).toEqual(["a", "b"]);
    const places = photoPlaces(
      itinerary,
      readTripPins(doc),
      new Map([
        ["a", ["p1", "p2"]],
        ["b", ["p2", "p3"]],
        ["c", ["p9"]],
      ]),
    );
    expect(places).toEqual([
      { pinId: "a", name: "해운대 바다", photoIds: ["p1", "p2"] },
      { pinId: "b", name: "돼지국밥 골목", photoIds: ["p3"] },
    ]);
  });

  it("투표로 정한 자리는 정한 장소 핀의 페이지 사진도 찾는다", () => {
    const doc = filled();
    createKakaoPin(doc, { placeId: "55", query: "밀면집" }, ctx("m"));
    chooseForSlot(doc, "s", "m", ctx("s"));
    const pins = readTripPins(doc);
    const itinerary = itineraryOf(doc);
    const photos = new Map([
      ["s", ["slot-photo"]],
      ["m", ["place-photo", "slot-photo"]],
    ]);

    expect(visitedPinIds(itinerary, pins)).toEqual(["a", "b", "s", "m"]);
    expect(photoPlaces(itinerary, pins, photos)).toEqual([
      {
        pinId: "s",
        name: expect.stringContaining("밀면집") as string,
        photoIds: ["slot-photo", "place-photo"],
      },
    ]);
    const content = buildRecap({
      itinerary,
      pins,
      photos,
      picked: new Set(["place-photo"]),
      people: null,
    });
    expect(content.days[0]!.stops.map((stop) => stop.photoIds)).toEqual([
      [],
      [],
      ["place-photo"],
    ]);
  });

  it("처음에는 곳마다 첫 장을 6장까지 고른다. 올린 기록이 있으면 그때 고른 것 가운데 남은 것이다", () => {
    const places = Array.from({ length: 8 }, (_, i) => ({
      pinId: `pin${i}`,
      name: `곳${i}`,
      photoIds: [`a${i}`, `b${i}`],
    }));

    expect(defaultPicks(places, [])).toEqual([
      "a0",
      "a1",
      "a2",
      "a3",
      "a4",
      "a5",
    ]);
    expect(defaultPicks(places, ["b3", "gone"])).toEqual(["b3"]);
  });
});

describe("보여 주기", () => {
  const days: RecapDay[] = [
    {
      number: 2,
      stops: [
        {
          name: "a,b",
          kakaoPlaceId: null,
          lat: 35.1,
          lng: 129.1,
          visit: null,
          memo: null,
          photoIds: [],
        },
        {
          name: "카카오",
          kakaoPlaceId: "42",
          lat: null,
          lng: null,
          visit: null,
          memo: null,
          photoIds: [],
        },
        {
          name: "c",
          kakaoPlaceId: null,
          lat: 35.2,
          lng: 129.2,
          visit: null,
          memo: null,
          photoIds: [],
        },
      ],
      night: null,
    },
  ];

  it("Day 제목은 시작 날짜로 센 날짜다", () => {
    expect(recapDayHeading("2027-03-14", 2)).toBe("Day 2 · 3월 15일(월)");
  });

  it("지도에는 찍은 좌표만 그리고 번호는 목록과 같다", () => {
    expect(recapMapLines(days)).toEqual({
      missing: 1,
      lines: [
        {
          day: 2,
          color: "#C2410C",
          points: [
            { lat: 35.1, lng: 129.1, label: "1" },
            { lat: 35.2, lng: 129.2, label: "3" },
          ],
        },
      ],
    });
  });

  it("링크는 숫자 장소 id나 좌표로만 만든다. 서버 값을 주소에 그대로 넣지 않는다", () => {
    expect(recapPlaceLink(days[0]!.stops[1]!)).toBe(
      "https://place.map.kakao.com/42",
    );
    expect(recapPlaceLink(days[0]!.stops[0]!)).toBe(
      "https://map.kakao.com/link/map/a%20b,35.1,129.1",
    );
    expect(
      recapPlaceLink({
        name: "x",
        kakaoPlaceId: "javascript:alert(1)",
        lat: null,
        lng: null,
      }),
    ).toBeNull();
  });
});
