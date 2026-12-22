import { beforeAll, describe, expect, it } from "vitest";
import {
  CLOSED_TEXT,
  hoursSummary,
  hoursWarning,
  loadHoursParser,
  readHours,
  spansText,
  type HoursParser,
  type OpenSpan,
} from "./openingHours";

// 2027-03-14는 일요일이다.
const SUNDAY = "2027-03-14";
const MONDAY = "2027-03-15";
const days = [
  { number: 1, date: SUNDAY },
  { number: 2, date: MONDAY },
  { number: 3, date: "2027-03-16" },
];

let Parser: HoursParser;

beforeAll(async () => {
  Parser = await loadHoursParser();
});

const at = (clock: string, atLeast = false) => {
  const [h, m] = clock.split(":").map(Number);
  return { at: (h ?? 0) * 60 + (m ?? 0), atLeast };
};

const span = (from: number, to: number, unknown = false): OpenSpan => ({
  from,
  to,
  unknown,
});

describe("영업시간 읽기", () => {
  it("그날 여는 때를 자정부터 센 분으로 준다. 자정을 넘는 때는 한 번으로 잇는다", () => {
    const hours = readHours(Parser, "Mo-Su 11:00-02:00", "FR");
    // 묻는 때는 전날 0시부터 다음 날 24시까지다. 맨 앞은 그 전날 밤부터 이어진 것이다.
    expect(hours.spans(MONDAY)).toEqual([
      span(-24 * 60, -22 * 60),
      span(-13 * 60, 2 * 60),
      span(11 * 60, 26 * 60),
      span(35 * 60, 48 * 60),
    ]);
    expect(spansText(hours.spans(MONDAY) ?? [])).toBe("11:00~다음 날 02:00");
  });

  it("요일, 쉬는 날, 24시간, 닫는 시각을 모르는 때를 글로 쓴다", () => {
    const shop = readHours(
      Parser,
      "Mo-Fr 09:00-12:00,13:00-18:00; Sa 10:00+; Su off",
      "JP",
    );
    expect(spansText(shop.spans(MONDAY) ?? [])).toBe(
      "09:00~12:00, 13:00~18:00",
    );
    expect(spansText(shop.spans(SUNDAY) ?? [])).toBe(CLOSED_TEXT);
    expect(spansText(shop.spans("2027-03-13") ?? [])).toBe(
      "10:00~24:00(확인 필요)",
    );
    const always = readHours(Parser, "24/7", "JP");
    expect(spansText(always.spans(MONDAY) ?? [])).toBe("24시간");
  });

  it("공휴일(PH)은 여행의 나라로 센다", () => {
    // 2027-05-06은 프랑스의 예수 승천일(목요일)이다.
    const hours = readHours(Parser, "Mo-Fr 09:00-18:00; PH off", "FR");
    expect(spansText(hours.spans("2027-05-06") ?? [])).toBe(CLOSED_TEXT);
    expect(spansText(hours.spans("2027-05-07") ?? [])).toBe("09:00~18:00");
  });

  it("읽지 못하는 글, 해와 달린 글, 공휴일을 모르는 나라는 셀 수 없다", () => {
    expect(readHours(Parser, "아무 때나", "FR").spans(MONDAY)).toBeNull();
    expect(
      readHours(Parser, "Mo-Su sunrise-sunset", "FR").spans(MONDAY),
    ).toBeNull();
    // 라이브러리가 영국의 공휴일은 주(state) 없이 세지 못한다.
    expect(
      readHours(Parser, "Mo-Fr 09:00-18:00; PH off", "GB").spans(MONDAY),
    ).toBeNull();
    expect(readHours(Parser, "Mo-Fr 09:00-18:00", "GB").spans(MONDAY)).toEqual([
      span(9 * 60, 18 * 60),
      span(33 * 60, 42 * 60),
    ]);
  });
});

describe("핀 카드의 영업시간", () => {
  it("핀을 둔 Day가 있으면 그날을 먼저 쓰고, 날짜마다 적는다", () => {
    const hours = readHours(Parser, "Mo-Sa 10:00-18:00; Su off", "JP");
    expect(hoursSummary(hours, days, 2)).toEqual({
      main: "Day 2 · 3월 15일(월): 10:00~18:00",
      days: [
        { label: "Day 1 · 3월 14일(일)", text: CLOSED_TEXT },
        { label: "Day 2 · 3월 15일(월)", text: "10:00~18:00" },
        { label: "Day 3 · 3월 16일(화)", text: "10:00~18:00" },
      ],
      raw: false,
    });
    expect(hoursSummary(hours, days, null).main).toBe("날마다 달라요");
  });

  it("날마다 같으면 한 줄로 쓰고, 셀 수 없으면 적힌 글 그대로다", () => {
    expect(
      hoursSummary(readHours(Parser, "Mo-Su 09:00-17:00", "JP"), days, null)
        .main,
    ).toBe("여행 기간 내내 09:00~17:00");
    expect(
      hoursSummary(
        readHours(Parser, "Mo-Fr 09:00-17:00", "JP"),
        days.slice(0, 1),
        null,
      ),
    ).toEqual({
      main: `Day 1 · 3월 14일(일): ${CLOSED_TEXT}`,
      days: [],
      raw: false,
    });
    expect(
      hoursSummary(
        readHours(Parser, "Su off; Mo 10:00-11:00", "JP"),
        days.slice(0, 1),
        null,
      ).main,
    ).toBe(`Day 1 · 3월 14일(일): ${CLOSED_TEXT}`);
    expect(
      hoursSummary(readHours(Parser, "Mo-Su sunset-23:00", "JP"), days, 1),
    ).toEqual({ main: "Mo-Su sunset-23:00", days: [], raw: true });
  });
});

describe("영업시간 경고", () => {
  const nineToSix = [span(9 * 60, 18 * 60), span(33 * 60, 42 * 60)];

  it("영업시간 안에 닿아 닫기 전에 떠나면 알리지 않는다", () => {
    expect(hoursWarning(nineToSix, at("10:00"), at("12:00"))).toBeNull();
    expect(hoursWarning(nineToSix, at("09:00"), at("18:00"))).toBeNull();
    expect(hoursWarning(nineToSix, at("10:00"), null)).toBeNull();
  });

  it("열기 전에 닿으면 여는 시각을, 닫은 뒤면 영업시간을 알린다", () => {
    expect(hoursWarning(nineToSix, at("08:00"), at("10:00"))).toBe(
      "도착할 때 아직 열지 않아요. 09:00에 열어요.",
    );
    expect(hoursWarning(nineToSix, at("19:00"), null)).toBe(
      "도착할 때 문을 닫은 뒤예요(영업 09:00~18:00).",
    );
  });

  it("머무는 동안 문을 닫으면 닫는 시각을 알린다", () => {
    expect(hoursWarning(nineToSix, at("17:00"), at("19:00"))).toBe(
      "머무는 동안 18:00에 문을 닫아요.",
    );
    expect(
      hoursWarning([span(9 * 60, 24 * 60)], at("23:00"), at("24:30")),
    ).toBe("머무는 동안 24:00에 문을 닫아요.");
  });

  it("그날 문을 열지 않으면 도착 시각을 몰라도 알린다", () => {
    const closed = [span(33 * 60, 42 * 60)];
    expect(hoursWarning(closed, null, null)).toBe("이날은 문을 열지 않아요.");
    expect(hoursWarning(closed, at("10:00"), null)).toBe(
      "이날은 문을 열지 않아요.",
    );
    expect(hoursWarning(nineToSix, null, null)).toBeNull();
  });

  it("빨라도 도착이면 그 뒤로 여는 때가 하나도 없을 때만 알린다", () => {
    expect(hoursWarning(nineToSix, at("08:00", true), null)).toBeNull();
    expect(hoursWarning(nineToSix, at("17:00", true), null)).toBeNull();
    expect(hoursWarning(nineToSix, at("18:30", true), null)).toBe(
      "빨라도 18:30에 닿아요. 그때는 문을 닫은 뒤예요(영업 09:00~18:00).",
    );
  });

  it("전날 밤부터 여는 때와 다음 날 새벽 도착을 센다. 열지 모르는 때는 알리지 않는다", () => {
    const bar = [span(-13 * 60, 2 * 60), span(11 * 60, 26 * 60)];
    expect(hoursWarning(bar, at("01:00"), at("01:30"))).toBeNull();
    expect(hoursWarning(bar, { at: 25 * 60, atLeast: false }, null)).toBeNull();
    expect(
      hoursWarning(
        bar,
        { at: 25 * 60, atLeast: false },
        { at: 27 * 60, atLeast: false },
      ),
    ).toBe("머무는 동안 다음 날 02:00에 문을 닫아요.");
    expect(
      hoursWarning([span(10 * 60, 12 * 60, true)], at("11:00"), at("13:00")),
    ).toBeNull();
  });
});
