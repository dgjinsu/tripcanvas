import { describe, expect, it } from "vitest";
import {
  formatNightsDays,
  formatTiming,
  formatTripDates,
  groupTrips,
  isArchived,
  splitTrips,
  tripTiming,
  tripToday,
} from "./tripList";

describe("내 여행 목록 계산", () => {
  it("오늘은 여행지의 날짜다. 기기 시간대를 보지 않는다", () => {
    // 한국 3월 15일 오전 10시는 뉴욕 3월 14일 밤 9시, 시드니 3월 15일 낮 12시다.
    const now = Date.parse("2027-03-15T10:00:00+09:00");
    expect(tripToday({ country: "KR", region: "부산" }, now)).toBe(
      "2027-03-15",
    );
    expect(tripToday({ region: "부산" }, now)).toBe("2027-03-15");
    expect(tripToday({ country: "US", region: "New York" }, now)).toBe(
      "2027-03-14",
    );
    expect(tripToday({ country: "AU", region: "Sydney" }, now)).toBe(
      "2027-03-15",
    );
    // 한국 3월 15일 오전 7시는 파리 3월 14일 밤 11시다.
    const early = Date.parse("2027-03-15T07:00:00+09:00");
    expect(tripToday({ country: "FR", region: "Paris" }, early)).toBe(
      "2027-03-14",
    );
  });

  it("다가오는 여행, 하는 중인 여행, 지난 여행을 나눈다", () => {
    expect(tripTiming("2027-03-14", "2027-03-16", "2027-03-02")).toEqual({
      kind: "upcoming",
      daysLeft: 12,
    });
    expect(tripTiming("2027-03-14", "2027-03-16", "2027-03-14")).toEqual({
      kind: "ongoing",
      dayNumber: 1,
    });
    expect(tripTiming("2027-03-14", "2027-03-16", "2027-03-16")).toEqual({
      kind: "ongoing",
      dayNumber: 3,
    });
    expect(tripTiming("2027-03-14", "2027-03-16", "2027-03-17")).toEqual({
      kind: "past",
    });
  });

  it("카드에 쓸 글", () => {
    expect(formatTiming({ kind: "upcoming", daysLeft: 12 })).toBe("D-12");
    expect(formatTiming({ kind: "upcoming", daysLeft: 1 })).toBe("내일 출발");
    expect(formatTiming({ kind: "upcoming", daysLeft: 100 })).toBe("D-100");
    expect(formatTiming({ kind: "upcoming", daysLeft: 120 })).toBe(
      "약 4개월 뒤",
    );
    expect(formatTiming({ kind: "upcoming", daysLeft: 1233 })).toBe(
      "약 3년 뒤",
    );
    expect(formatTiming({ kind: "ongoing", dayNumber: 2 })).toBe(
      "여행 중 · Day 2",
    );
    expect(formatTiming({ kind: "past" })).toBe("지난 여행");
    expect(formatNightsDays("2027-03-14", "2027-03-16")).toBe("2박 3일");
    expect(formatNightsDays("2027-03-14", "2027-03-14")).toBe("당일치기");
  });

  it("올해가 아닌 여행에는 해를 쓴다", () => {
    const today = "2027-03-02";
    expect(formatTripDates("2027-05-03", "2027-05-05", today)).toBe(
      "5월 3일(월) – 5일(수)",
    );
    expect(formatTripDates("2030-05-03", "2030-05-05", today)).toBe(
      "2030년 5월 3일(금) – 5일(일)",
    );
    expect(formatTripDates("2028-12-31", "2029-01-01", today)).toBe(
      "2028년 12월 31일(일) – 2029년 1월 1일(월)",
    );
  });

  it("다가오는 여행은 출발이 가까운 순서, 지난 여행은 최근에 다녀온 순서다", () => {
    const trips = [
      { id: "a", startDate: "2027-05-01", endDate: "2027-05-02" },
      { id: "b", startDate: "2027-01-01", endDate: "2027-01-03" },
      { id: "c", startDate: "2027-03-01", endDate: "2027-03-20" },
      { id: "d", startDate: "2027-02-01", endDate: "2027-02-02" },
      { id: "e", startDate: "2027-04-01", endDate: "2027-04-01" },
    ];
    const { upcoming, past } = splitTrips(
      trips,
      Date.parse("2027-03-10T12:00:00+09:00"),
    );
    expect(upcoming.map((t) => t.id)).toEqual(["c", "e", "a"]);
    expect(past.map((t) => t.id)).toEqual(["d", "b"]);
  });

  it("지난 여행인지는 그 여행지의 오늘로 본다", () => {
    // 한국은 이미 3월 17일이지만 뉴욕은 아직 3월 16일, 여행의 마지막 날이다.
    const now = Date.parse("2027-03-17T09:00:00+09:00");
    const trips = [
      { id: "seoul", startDate: "2027-03-14", endDate: "2027-03-16" },
      {
        id: "ny",
        startDate: "2027-03-14",
        endDate: "2027-03-16",
        country: "US",
        region: "New York",
      },
    ];
    const { upcoming, past } = splitTrips(trips, now);
    expect(upcoming.map((t) => t.id)).toEqual(["ny"]);
    expect(past.map((t) => t.id)).toEqual(["seoul"]);
  });

  it("보관한 여행은 다가오는 여행과 지난 여행에서 빼고 최근에 보관한 순서로 따로 둔다 (결정 0108)", () => {
    const now = Date.parse("2027-03-01T10:00:00+09:00");
    const base = { region: "부산", country: "KR" };
    const trips = [
      { ...base, id: "a", startDate: "2027-04-01", endDate: "2027-04-02" },
      {
        ...base,
        id: "b",
        startDate: "2027-05-01",
        endDate: "2027-05-02",
        archivedAt: "2027-02-01T00:00:00Z",
      },
      { ...base, id: "c", startDate: "2027-01-01", endDate: "2027-01-02" },
      {
        ...base,
        id: "d",
        startDate: "2026-12-01",
        endDate: "2026-12-02",
        // 소수 자리가 있어도 시각으로 견준다. b보다 늦다.
        archivedAt: "2027-02-01T00:00:00.5Z",
      },
      {
        ...base,
        id: "e",
        startDate: "2026-11-01",
        endDate: "2026-11-02",
        archivedAt: null,
      },
    ];
    const grouped = groupTrips(trips, now);
    expect(grouped.upcoming.map((t) => t.id)).toEqual(["a"]);
    expect(grouped.past.map((t) => t.id)).toEqual(["c", "e"]);
    expect(grouped.archived.map((t) => t.id)).toEqual(["d", "b"]);
    expect(isArchived({})).toBe(false);
    expect(isArchived({ archivedAt: null })).toBe(false);
    expect(isArchived({ archivedAt: "2027-02-01T00:00:00Z" })).toBe(true);
  });
});
