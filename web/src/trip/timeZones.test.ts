import { describe, expect, it } from "vitest";
import {
  countryZone,
  guessZone,
  isKnownZone,
  isZoneOf,
  localTimeNote,
  msUntilNextDay,
  offsetText,
  SEOUL,
  tripTimeZone,
  zoneChanges,
  zoneChoices,
  zonedDate,
  zonedMinutes,
  zoneOffset,
} from "./timeZones";
import { DOMESTIC, otherCountries, POPULAR_COUNTRIES } from "./countries";

// 시간대는 모두 Intl에 이름으로 넘긴다. 이 기기의 시간대에 기대는 값은 없다.
const at = (iso: string) => Date.parse(iso);
const HOUR = 3_600_000;
const ALL_COUNTRY_CODES = [
  DOMESTIC,
  ...POPULAR_COUNTRIES.map((c) => c.code),
  ...otherCountries().map((c) => c.code),
];

describe("여행의 시간대", () => {
  it("국내 여행은 서울이다. 고른 값과 나라를 모르던 여행도 같다", () => {
    expect(tripTimeZone({ country: "KR", region: "부산" })).toBe(SEOUL);
    expect(tripTimeZone({ region: "부산" })).toBe(SEOUL);
    expect(
      tripTimeZone({ country: "KR", timeZone: "Europe/Paris", region: "x" }),
    ).toBe(SEOUL);
  });

  it("시간대가 하나인 나라는 나라로 정한다", () => {
    expect(tripTimeZone({ country: "FR", region: "Paris" })).toBe(
      "Europe/Paris",
    );
    expect(tripTimeZone({ country: "JP", region: "Osaka" })).toBe("Asia/Tokyo");
    expect(zoneChoices("FR")).toBeNull();
    expect(isZoneOf("FR", "Europe/Paris")).toBe(true);
    expect(isZoneOf("FR", "Europe/Berlin")).toBe(false);
  });

  it("시간대가 여럿인 나라는 고른 값을 쓴다", () => {
    expect(
      tripTimeZone({
        country: "US",
        region: "Los Angeles",
        timeZone: "America/New_York",
      }),
    ).toBe("America/New_York");
  });

  it("고르지 않았거나 다른 나라의 값이면 지역 글로 짐작한다", () => {
    expect(tripTimeZone({ country: "US", region: "New York" })).toBe(
      "America/New_York",
    );
    expect(
      tripTimeZone({
        country: "US",
        region: "Honolulu",
        timeZone: "Europe/Paris",
      }),
    ).toBe("Pacific/Honolulu");
    expect(tripTimeZone({ country: "AU", region: "Gold Coast" })).toBe(
      "Australia/Brisbane",
    );
    expect(tripTimeZone({ country: "ID", region: "Jakarta" })).toBe(
      "Asia/Jakarta",
    );
  });

  it("짐작하지 못하면 목록의 첫 줄이다", () => {
    expect(guessZone("US", "Road trip")).toBe("America/Los_Angeles");
    expect(guessZone("AU", "")).toBe("Australia/Sydney");
    expect(guessZone("RU", "?")).toBe("Europe/Moscow");
  });

  it("영어 말은 낱말로만 찾는다. 긴 말이 먼저다", () => {
    // "la"가 "Atlanta" 안에서 걸리면 서부가 된다.
    expect(guessZone("US", "Atlanta")).toBe("America/New_York");
    expect(guessZone("US", "LA")).toBe("America/Los_Angeles");
    expect(guessZone("BR", "Rio Branco")).toBe("America/Rio_Branco");
    expect(guessZone("BR", "Rio")).toBe("America/Sao_Paulo");
    expect(guessZone("MX", "Baja California Sur")).toBe("America/Mazatlan");
    expect(guessZone("MX", "Baja California")).toBe("America/Tijuana");
  });

  it("한국어 이름도 짐작한다", () => {
    expect(guessZone("US", "하와이 가족여행")).toBe("Pacific/Honolulu");
    expect(guessZone("ID", "발리")).toBe("Asia/Makassar");
    expect(guessZone("RU", "블라디보스토크")).toBe("Asia/Vladivostok");
  });

  it("모든 나라에 시간대가 있고, 고를 수 있는 시간대는 모두 이 브라우저가 안다", () => {
    for (const code of ALL_COUNTRY_CODES) {
      const zones = zoneChoices(code)?.map((c) => c.zone) ?? [
        countryZone(code),
      ];
      for (const zone of zones) {
        expect(isKnownZone(zone), `${code} ${zone}`).toBe(true);
      }
    }
    expect(isKnownZone("Mars/Olympus")).toBe(false);
  });

  it("고를 수 있는 해외 나라는 모두 시간대 표에 있다. 빠지면 서울로 센다", () => {
    const missing = ALL_COUNTRY_CODES.filter(
      (code) => code !== DOMESTIC && countryZone(code) === SEOUL,
    );
    expect(missing).toEqual([]);
  });

  it("한 나라 목록에 같은 시간대가 두 번 나오지 않는다", () => {
    for (const code of ALL_COUNTRY_CODES) {
      const zones = zoneChoices(code)?.map((c) => c.zone) ?? [];
      expect(new Set(zones).size).toBe(zones.length);
    }
  });
});

describe("그 시간대의 날짜와 시각", () => {
  it("서울: 자정 직전과 직후를 한국 시각으로 나눈다. UTC로는 아직 전날이다", () => {
    expect(zonedDate(at("2027-03-14T23:59:59.999+09:00"), SEOUL)).toBe(
      "2027-03-14",
    );
    expect(zonedDate(at("2027-03-15T00:00:00+09:00"), SEOUL)).toBe(
      "2027-03-15",
    );
    expect(zonedDate(at("2026-12-31T15:00:00Z"), SEOUL)).toBe("2027-01-01");
    expect(zoneOffset(at("2027-07-01T00:00:00Z"), SEOUL)).toBe(540);
  });

  it("파리: 겨울은 UTC+1, 여름은 UTC+2다", () => {
    const zone = "Europe/Paris";
    expect(zoneOffset(at("2027-01-10T12:00:00Z"), zone)).toBe(60);
    expect(zoneOffset(at("2027-07-10T12:00:00Z"), zone)).toBe(120);
    // 2027-03-28 01:00 UTC에 02:00 → 03:00으로 당긴다.
    expect(zonedMinutes(at("2027-03-28T00:59:00Z"), zone)).toBe(1 * 60 + 59);
    expect(zonedMinutes(at("2027-03-28T01:00:00Z"), zone)).toBe(3 * 60);
  });

  it("뉴욕: 서울보다 하루 늦게 날짜가 바뀐다", () => {
    const zone = "America/New_York";
    const now = at("2027-03-15T10:00:00+09:00");
    expect(zonedDate(now, SEOUL)).toBe("2027-03-15");
    expect(zonedDate(now, zone)).toBe("2027-03-14");
    expect(zonedMinutes(now, zone)).toBe(21 * 60);
  });

  it("시드니: 남반구라 1월이 여름 시간이다", () => {
    const zone = "Australia/Sydney";
    expect(zoneOffset(at("2027-01-10T00:00:00Z"), zone)).toBe(660);
    expect(zoneOffset(at("2027-07-10T00:00:00Z"), zone)).toBe(600);
    expect(zonedDate(at("2027-01-09T13:00:00Z"), zone)).toBe("2027-01-10");
  });

  it("30분, 45분 차이 나는 곳도 센다", () => {
    expect(zoneOffset(at("2027-01-10T00:00:00Z"), "Asia/Katmandu")).toBe(345);
    expect(offsetText(345)).toBe("+0545");
    expect(offsetText(-210)).toBe("-0330");
    expect(offsetText(0)).toBe("+0000");
  });
});

describe("다음 날까지 남은 시간", () => {
  it("서울은 늘 24시간 하루다. 0보다 크다", () => {
    expect(msUntilNextDay(at("2027-03-14T23:59:59+09:00"), SEOUL)).toBe(1000);
    expect(msUntilNextDay(at("2027-03-15T00:00:00+09:00"), SEOUL)).toBe(
      24 * HOUR,
    );
  });

  it("파리: 여름 시간이 시작하는 날은 23시간이다", () => {
    const zone = "Europe/Paris";
    const start = at("2027-03-28T00:00:00+01:00");
    expect(msUntilNextDay(start, zone)).toBe(23 * HOUR);
    const next = start + msUntilNextDay(start, zone);
    expect(zonedDate(next, zone)).toBe("2027-03-29");
    expect(zonedDate(next - 1, zone)).toBe("2027-03-28");
  });

  it("파리: 여름 시간이 끝나는 날은 25시간이다. 바뀌기 전에 물어도 같다", () => {
    const zone = "Europe/Paris";
    const start = at("2027-10-31T00:00:00+02:00");
    expect(msUntilNextDay(start, zone)).toBe(25 * HOUR);
    const late = at("2027-10-31T22:00:00+01:00");
    expect(msUntilNextDay(late, zone)).toBe(2 * HOUR);
  });

  it("뉴욕과 시드니도 날이 바뀌는 때를 맞힌다", () => {
    for (const [zone, from] of [
      ["America/New_York", "2027-03-13T12:00:00Z"],
      ["America/New_York", "2027-11-06T12:00:00Z"],
      ["Australia/Sydney", "2027-04-03T01:00:00Z"],
      ["Australia/Sydney", "2027-10-02T01:00:00Z"],
    ] as const) {
      let now = at(from);
      for (let day = 0; day < 3; day += 1) {
        const before = zonedDate(now, zone);
        const next = now + msUntilNextDay(now, zone);
        expect(zonedDate(next, zone), `${zone} ${before}`).not.toBe(before);
        expect(zonedDate(next - 1, zone)).toBe(before);
        now = next + 7 * HOUR;
      }
    }
  });

  it("자정에 시계를 당기는 곳은 1시에 날이 바뀐다", () => {
    // 칠레 산티아고는 2027-09-05 00:00(UTC-4)에 01:00(UTC-3)으로 당긴다.
    const zone = "America/Santiago";
    const now = at("2027-09-04T22:00:00-04:00");
    const next = now + msUntilNextDay(now, zone);
    expect(zonedDate(next, zone)).toBe("2027-09-05");
    expect(zonedDate(next - 1, zone)).toBe("2027-09-04");
  });
});

describe("시계가 바뀐 때", () => {
  it("파리의 한 해에 두 번이다. 분까지 맞힌다", () => {
    const changes = zoneChanges(
      "Europe/Paris",
      at("2027-01-01T00:00:00Z"),
      at("2028-01-01T00:00:00Z"),
    );
    expect(changes).toEqual([
      { at: at("2027-03-28T01:00:00Z"), from: 60, to: 120 },
      { at: at("2027-10-31T01:00:00Z"), from: 120, to: 60 },
    ]);
  });

  it("서울은 바뀌지 않는다", () => {
    expect(
      zoneChanges(
        SEOUL,
        at("2027-01-01T00:00:00Z"),
        at("2028-01-01T00:00:00Z"),
      ),
    ).toEqual([]);
  });
});

describe("현지 시각 글", () => {
  const now = at("2027-03-15T00:30:00Z");

  it("기기와 여행지의 시계가 다르면 여행지의 지금 시각이다", () => {
    expect(localTimeNote(now, "Europe/Paris", 540)).toBe("현지 01:30");
    expect(localTimeNote(now, "America/New_York", 540)).toBe("현지 20:30");
  });

  it("시계가 같으면 null이다. 이름이 다른 시간대여도 같다", () => {
    expect(localTimeNote(now, SEOUL, 540)).toBeNull();
    expect(localTimeNote(now, "Asia/Tokyo", 540)).toBeNull();
  });
});
