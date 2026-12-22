import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import type { Trip } from "../api/endpoints";
import { readLegTimes, setLegTime } from "../collab/legTimes";
import { confirmLodging, readLodging } from "../collab/lodging";
import { createDroppedPin, createKakaoPin } from "../collab/pins";
import { confirmPin, readRoute } from "../collab/route";
import {
  readDayStarts,
  setDayStart,
  setPinArriveAt,
  setPinStay,
} from "../collab/schedule";
import { chooseForSlot, createSlot, readTripPins } from "../collab/slots";
import { dayCount } from "../trip/days";
import { tripTimeZone } from "../trip/timeZones";
import {
  calendarEvents,
  calendarFile,
  calendarFileName,
  escapeText,
  foldLine,
} from "./calendarFile";
import { buildItinerary, withoutRegion } from "./itinerary";
import { AT_LEAST_NOTE, itineraryText } from "./itineraryText";

// 일정 내보내기(결정 0065). 문서를 실제로 채우고 화면처럼 읽어 글과 파일을 만든다.

const trip: Trip = {
  id: "t-1",
  title: "부산 2박 3일",
  startDate: "2027-03-14",
  endDate: "2027-03-16",
  region: "부산",
};
const ORIGIN = Symbol("test");
const NOW = Date.UTC(2027, 1, 1, 3, 4, 5);

function writer(doc: Y.Doc) {
  const ctx = (id: string) => ({
    participantId: "minji",
    origin: ORIGIN,
    now: () => 100,
    newId: () => id,
  });
  return {
    kakao(id: string, query: string, day: number | null, more = {}) {
      createKakaoPin(doc, { placeId: `9${id}`, query, ...more }, ctx(id));
      confirmPin(doc, id, day, ctx(id));
    },
    dropped(id: string, name: string | null, day: number | null) {
      createDroppedPin(
        doc,
        { position: { lat: 35.1, lng: 129.2 }, ...(name ? { name } : {}) },
        ctx(id),
      );
      confirmPin(doc, id, day, ctx(id));
    },
    stay(id: string, query: string, nights: number[]) {
      createKakaoPin(
        doc,
        { placeId: `9${id}`, query, category: "lodging" },
        ctx(id),
      );
      confirmLodging(doc, id, nights, ctx(id));
    },
    slot: (id: string, title: string, day: number) =>
      createSlot(doc, { title, day }, ctx(id)),
    choose: (slot: string, pin: string) =>
      chooseForSlot(doc, slot, pin, ctx(slot)),
    at: (id: string, minutes: number) =>
      setPinArriveAt(doc, id, minutes, ORIGIN),
    for: (id: string, minutes: number) => setPinStay(doc, id, minutes, ORIGIN),
    memo: (id: string, memo: string) =>
      (doc.getMap("pins").get(id) as Y.Map<unknown>).set("memo", memo),
    start: (day: number, minutes: number) =>
      setDayStart(doc, day, minutes, ORIGIN),
    leg: (from: string, to: string, minutes: number) =>
      setLegTime(doc, from, to, { minutes, mode: "taxi" }, ORIGIN),
  };
}

function exported(
  fill: (write: ReturnType<typeof writer>) => void,
  of: Trip = trip,
) {
  const doc = new Y.Doc();
  fill(writer(doc));
  const total = dayCount(of.startDate, of.endDate);
  const itinerary = buildItinerary({
    trip: of,
    pins: readTripPins(doc),
    route: readRoute(doc, total),
    lodging: readLodging(doc, total),
    dayStarts: readDayStarts(doc, total),
    legTimes: readLegTimes(doc),
  });
  const events = calendarEvents(itinerary, of.id);
  return {
    itinerary,
    events,
    text: itineraryText(itinerary),
    file: calendarFile(itinerary.title, events, NOW, tripTimeZone(of)),
    event: (uid: string) =>
      events.find((e) => e.uid === `${uid}@t-1.tripcanvas`),
  };
}

const unfold = (file: string) => file.replaceAll("\r\n ", "");

describe("글로 복사", () => {
  it("Day마다 시각, 장소, 머무는 시간, 메모, 숙소를 적는다", () => {
    const { text } = exported((w) => {
      w.kakao("a", "부산 파도카페", 1);
      w.at("a", 8 * 60 + 30);
      w.for("a", 90);
      w.memo("a", "주차가 안 돼요");
      w.dropped("b", "바다 계단", 1);
      w.slot("c", "저녁 밥집", 1);
      w.at("c", 18 * 60);
      w.stay("h", "부산 달빛스테이", [1]);
    });
    expect(text).toBe(
      [
        "부산 2박 3일",
        "3월 14일(일) – 16일(화) · 부산",
        "",
        "[Day 1 · 3월 14일(일)]",
        "1. 08:30 부산 파도카페 (1시간 30분 머물기)",
        "   메모: 주차가 안 돼요",
        "   https://place.map.kakao.com/9a",
        "2. 바다 계단 (빨라도 10:00 도착)",
        `   https://map.kakao.com/link/map/${encodeURIComponent("바다 계단")},35.1,129.2`,
        "3. 18:00 정할 자리: 저녁 밥집",
        "묵는 숙소: 부산 달빛스테이",
        "   https://place.map.kakao.com/9h",
        "",
        "[Day 2 · 3월 15일(월)]",
        "아직 정한 장소가 없어요.",
        "묵는 숙소: 아직 정하지 않았어요",
        "",
        "[Day 3 · 3월 16일(화)]",
        "아직 정한 장소가 없어요.",
        "",
        AT_LEAST_NOTE,
      ].join("\n"),
    );
  });

  it("빈 여행도 Day를 모두 적고, 빨라도 안내는 없다", () => {
    const { text, events } = exported(() => undefined);
    expect(text.match(/아직 정한 장소가 없어요/g)).toHaveLength(3);
    expect(text).not.toContain("빨라도");
    expect(events).toEqual([]);
  });

  it("숙소에서 나서는 시각과 자정을 넘긴 시각을 적는다", () => {
    const { text } = exported((w) => {
      w.stay("h", "달빛스테이", [1]);
      w.start(2, 9 * 60);
      w.dropped("a", "야시장", 2);
      w.at("a", 23 * 60);
      w.for("a", 60);
      w.dropped("b", "심야 라멘", 2);
      w.at("b", 40);
    });
    expect(text).toContain("숙소에서 09:00 출발\n1. 23:00 야시장");
    expect(text).toContain("2. 다음 날 00:40 심야 라멘");
  });

  it("사람이 적은 구간 시간으로 도착 시각을 센다. 위치를 모르는 카카오 핀 사이도 된다(결정 0104)", () => {
    const { text } = exported((w) => {
      w.kakao("a", "부산 파도카페", 1);
      w.at("a", 9 * 60);
      w.for("a", 60);
      w.kakao("b", "부산 시장", 1);
      w.for("b", 30);
      w.kakao("c", "부산 타워", 1);
      w.leg("a", "b", 20);
    });
    expect(text).toContain("2. 부산 시장 (10:20 도착, 30분 머물기)");
    // b에서 c는 적지 않아 빨라도다.
    expect(text).toContain("3. 부산 타워 (빨라도 10:50 도착)");
  });

  it("Day가 없는 장소는 넣지 않고 수만 센다", () => {
    const { itinerary, text } = exported((w) => w.dropped("a", "언젠가", null));
    expect(itinerary.unscheduled).toBe(1);
    expect(text).not.toContain("언젠가");
  });
});

describe("내보낼 이름(결정 0007)", () => {
  it("카카오 핀은 사람이 쓴 이름, 없으면 검색어를 쓴다", () => {
    const { itinerary } = exported((w) => {
      w.kakao("a", "부산 스타벅스", 1);
      w.kakao("b", "부산 스타벅스", 1, { name: "우리 만나는 곳" });
      w.dropped("c", null, 1);
    });
    expect(itinerary.days[0]?.stops.map((s) => [s.name, s.where])).toEqual([
      ["부산 스타벅스", "부산 스타벅스"],
      ["우리 만나는 곳", "부산 스타벅스"],
      ["이름 없는 장소", "이름 없는 장소"],
    ]);
  });

  it("지역은 낱말이 통째로 같을 때만 뗀다", () => {
    expect(withoutRegion("부산  해운대 파도호텔", "부산")).toBe(
      "해운대 파도호텔",
    );
    expect(withoutRegion("부산 타워", "부산")).toBe("부산 타워");
    expect(withoutRegion("부산역", "부산")).toBe("부산역");
    expect(withoutRegion("부산", "부산")).toBe("부산");
    expect(withoutRegion("제주 시 흑돼지 골목", " 제주  시 ")).toBe(
      "흑돼지 골목",
    );
    expect(withoutRegion("서울 숲", "")).toBe("서울 숲");
  });

  it("장소로 정한 자리는 그 장소 이름과 링크로, 자리의 시각에 적는다", () => {
    const { event } = exported((w) => {
      w.kakao("p", "부산 횟집", null);
      w.slot("s", "저녁 밥집", 1);
      w.at("s", 18 * 60);
      w.choose("s", "p");
    });
    expect(event("place-s")).toMatchObject({
      summary: "부산 횟집",
      url: "https://place.map.kakao.com/9p",
      tentative: false,
    });
  });
});

describe("캘린더 일정", () => {
  it("방문 시각이 있으면 시각 있는 일정이다. 머무는 시간을 모르면 끝을 적지 않는다", () => {
    const { event, file } = exported((w) => {
      w.dropped("a", "바다 계단", 1);
      w.at("a", 8 * 60 + 30);
      w.for("a", 90);
      w.dropped("b", "등대", 1);
      w.at("b", 13 * 60);
    });
    expect(event("place-a")).toMatchObject({
      start: "20270314T083000",
      end: "20270314T100000",
      position: { lat: 35.1, lng: 129.2 },
    });
    expect(event("place-b")).toMatchObject({
      start: "20270314T130000",
      end: null,
    });
    expect(event("place-b")?.description).toContain("머무는 시간은 아직");
    expect(file).toContain("DTSTART;TZID=Asia/Seoul:20270314T083000\r\n");
    expect(file).toContain("GEO:35.1;129.2\r\n");
  });

  it("자정을 넘긴 일정은 다음 날짜로 쓴다", () => {
    const { event } = exported(
      (w) => {
        w.dropped("a", "야시장", 1);
        w.at("a", 23 * 60);
        w.for("a", 90);
        w.dropped("b", "심야 라멘", 1);
        w.at("b", 60);
        w.for("b", 30);
      },
      { ...trip, startDate: "2027-02-28", endDate: "2027-02-28" },
    );
    expect(event("place-a")).toMatchObject({
      start: "20270228T230000",
      end: "20270301T003000",
    });
    expect(event("place-b")).toMatchObject({
      start: "20270301T010000",
      end: "20270301T013000",
    });
  });

  it("시각이 없는 장소는 그날 종일 일정의 설명에 순서대로 들어간다", () => {
    const { event, events } = exported((w) => {
      w.dropped("a", "가", 2);
      w.dropped("b", "나", 2);
    });
    expect(events.map((e) => e.uid)).toEqual(["day-2@t-1.tripcanvas"]);
    expect(event("day-2")).toMatchObject({
      allDay: true,
      start: "20270315",
      end: "20270316",
      summary: "부산 2박 3일 Day 2",
    });
    expect(event("day-2")?.description).toMatch(/^1\. 가\n[^]*\n2\. 나\n/);
  });

  it("숙소는 묵는 밤마다 종일 일정 하나다", () => {
    const { events, file } = exported((w) => {
      w.stay("h", "부산 달빛스테이", [1, 2]);
    });
    expect(events.map((e) => [e.uid, e.start, e.end, e.summary])).toEqual([
      [
        "night-1@t-1.tripcanvas",
        "20270314",
        "20270315",
        "숙소: 부산 달빛스테이",
      ],
      [
        "night-2@t-1.tripcanvas",
        "20270315",
        "20270316",
        "숙소: 부산 달빛스테이",
      ],
    ]);
    expect(file).toContain("DTSTART;VALUE=DATE:20270314\r\n");
  });

  it("시각, 이름, 숙소를 바꿔 다시 받아도 UID가 같고 번호는 커진다", () => {
    const uids = (time: number, hotel: string) =>
      exported((w) => {
        w.dropped("a", hotel, 1);
        w.at("a", time);
        w.stay(hotel, hotel, [1]);
      }).events.map((e) => e.uid);
    expect(uids(600, "x")).toEqual(uids(700, "y"));
    expect(new Set(uids(600, "x")).size).toBe(3);
    const sequence = (now: number) =>
      Number(
        /SEQUENCE:(\d+)/.exec(
          calendarFile(
            "가",
            exported((w) => w.dropped("a", "가", 1)).events,
            now,
            "Asia/Seoul",
          ),
        )?.[1],
      );
    expect(sequence(NOW + 60_000)).toBeGreaterThan(sequence(NOW));
    expect(sequence(Date.UTC(2100, 0))).toBeLessThan(2 ** 31);
  });

  it("국내 여행의 시간대는 서울이다. 시계가 바뀌지 않아 정의가 한 줄이다", () => {
    const { file } = exported((w) => {
      w.dropped("a", "등대", 1);
      w.at("a", 600);
    });
    expect(file).toContain(
      [
        "BEGIN:VTIMEZONE",
        "TZID:Asia/Seoul",
        "BEGIN:STANDARD",
        "DTSTART:19700101T000000",
        "TZOFFSETFROM:+0900",
        "TZOFFSETTO:+0900",
        "END:STANDARD",
        "END:VTIMEZONE",
      ].join("\r\n"),
    );
  });

  it("해외 여행은 그 여행지의 시간대로 적고, 여름 시간이 바뀌는 때를 넣는다(결정 0095)", () => {
    // 파리는 2027-03-28 02:00에 03:00으로 당긴다. 여행은 그 앞뒤에 걸친다.
    const paris: Trip = {
      ...trip,
      startDate: "2027-03-27",
      endDate: "2027-03-29",
      region: "Paris",
      country: "FR",
    };
    const { file, event } = exported((w) => {
      w.dropped("a", "루브르", 1);
      w.at("a", 9 * 60);
      w.dropped("b", "오르세", 3);
      w.at("b", 10 * 60);
    }, paris);
    expect(event("place-a")?.start).toBe("20270327T090000");
    expect(file).toContain("DTSTART;TZID=Europe/Paris:20270327T090000\r\n");
    expect(file).toContain("DTSTART;TZID=Europe/Paris:20270329T100000\r\n");
    expect(file).not.toContain("Asia/Seoul");
    expect(file).toContain(
      [
        "TZID:Europe/Paris",
        "BEGIN:STANDARD",
        "DTSTART:19700101T000000",
        "TZOFFSETFROM:+0100",
        "TZOFFSETTO:+0100",
        "END:STANDARD",
        "BEGIN:DAYLIGHT",
        "DTSTART:20270328T020000",
        "TZOFFSETFROM:+0100",
        "TZOFFSETTO:+0200",
        "END:DAYLIGHT",
        "END:VTIMEZONE",
      ].join("\r\n"),
    );
  });

  it("남반구 여행은 1월이 여름 시간이다", () => {
    const sydney: Trip = {
      ...trip,
      startDate: "2027-04-03",
      endDate: "2027-04-05",
      region: "Sydney",
      country: "AU",
    };
    const { file } = exported((w) => {
      w.dropped("a", "오페라 하우스", 1);
      w.at("a", 9 * 60);
    }, sydney);
    // 2027-04-04 03:00(UTC+11)에 02:00(UTC+10)으로 돌린다.
    expect(file).toContain(
      [
        "TZID:Australia/Sydney",
        "BEGIN:DAYLIGHT",
        "DTSTART:19700101T000000",
        "TZOFFSETFROM:+1100",
        "TZOFFSETTO:+1100",
        "END:DAYLIGHT",
        "BEGIN:STANDARD",
        "DTSTART:20270404T030000",
        "TZOFFSETFROM:+1100",
        "TZOFFSETTO:+1000",
        "END:STANDARD",
      ].join("\r\n"),
    );
  });

  it("정할 자리는 아직 정하지 않은 일정으로 표시한다", () => {
    const { event, file } = exported((w) => {
      w.slot("s", "저녁 밥집", 1);
      w.at("s", 18 * 60);
    });
    expect(event("place-s")?.summary).toBe("정할 자리: 저녁 밥집");
    expect(file).toContain("STATUS:TENTATIVE\r\n");
  });
});

describe("캘린더 파일의 글(RFC 5545)", () => {
  it("역슬래시, 쉼표, 쌍반점, 줄바꿈을 이스케이프하고 제어 문자를 뺀다", () => {
    expect(escapeText("a\\b;c,d\r\ne\nf:g")).toBe("a\\\\b\\;c\\,d\\ne\\nf:g");
    expect(escapeText("가\u0007나\t다")).toBe("가 나 다");
  });

  it("75바이트마다 접고 한글과 그림 문자를 자르지 않는다", () => {
    const line = `SUMMARY:a${"가나다🌊".repeat(40)}`;
    const folded = foldLine(line);
    const bytes = folded
      .split("\r\n")
      .map((part) => new TextEncoder().encode(part).length);
    expect(Math.max(...bytes)).toBeLessThanOrEqual(75);
    expect(Math.min(...bytes.slice(0, -1))).toBeGreaterThan(71);
    // 글자를 자르면 바이트로 바꿨다 되돌릴 때 깨진 글자가 된다.
    expect(new TextDecoder().decode(new TextEncoder().encode(folded))).toBe(
      folded,
    );
    expect(unfold(folded)).toBe(line);
    expect(foldLine("a".repeat(75))).toBe("a".repeat(75));
    expect(foldLine("a".repeat(76))).toBe(`${"a".repeat(75)}\r\n a`);
  });

  it("모든 줄이 CRLF로 끝나고 75바이트를 넘지 않는다", () => {
    const { file } = exported((w) => {
      w.kakao("a", "부산 파도카페", 1);
      w.at("a", 600);
      w.memo("a", "아주 긴 메모, 쉼표와; 쌍반점 ".repeat(5).trim());
      w.stay("h", "부산 달빛스테이", [1, 2]);
    });
    expect(file.endsWith("END:VCALENDAR\r\n")).toBe(true);
    expect(file.replaceAll("\r\n", "")).not.toMatch(/[\r\n]/);
    for (const line of file.split("\r\n")) {
      expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    }
    expect(unfold(file)).toContain("아주 긴 메모\\, 쉼표와\\; 쌍반점");
    expect(file).toContain("DTSTAMP:20270201T030405Z\r\n");
    expect(file.match(/BEGIN:VEVENT/g)).toHaveLength(4);
    expect(file.match(/END:VEVENT/g)).toHaveLength(4);
  });

  it("파일 이름에 쓸 수 없는 글자를 뺀다", () => {
    expect(calendarFileName('부산/제주: "봄" 여행?')).toBe(
      "부산 제주 봄 여행.ics",
    );
    expect(calendarFileName("...")).toBe("여행 일정.ics");
  });
});
