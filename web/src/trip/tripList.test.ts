import { describe, expect, it } from "vitest";
import {
  formatNightsDays,
  formatTiming,
  formatTripDates,
  splitTrips,
  todayDate,
  tripTiming,
} from "./tripList";

describe("내 여행 목록 계산", () => {
  it("오늘을 이 기기의 날짜로 쓴다", () => {
    expect(todayDate(new Date(2027, 2, 5, 23, 59))).toBe("2027-03-05");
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
    const { upcoming, past } = splitTrips(trips, "2027-03-10");
    expect(upcoming.map((t) => t.id)).toEqual(["c", "e", "a"]);
    expect(past.map((t) => t.id)).toEqual(["d", "b"]);
  });
});
