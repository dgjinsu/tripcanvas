import { describe, expect, it } from "vitest";
import {
  dayCount,
  formatDate,
  formatDateRange,
  parseDate,
  tripDays,
  formatMoment,
  formatShortRange,
} from "./days";

describe("tripDays", () => {
  it("기간만큼 Day를 만든다", () => {
    expect(tripDays("2027-03-14", "2027-03-16")).toEqual([
      { number: 1, date: "2027-03-14" },
      { number: 2, date: "2027-03-15" },
      { number: 3, date: "2027-03-16" },
    ]);
  });

  it("하루짜리 여행은 Day 1 하나다", () => {
    expect(tripDays("2027-03-14", "2027-03-14")).toEqual([
      { number: 1, date: "2027-03-14" },
    ]);
  });

  it("달과 해가 바뀌어도 이어 센다", () => {
    expect(tripDays("2026-12-31", "2027-01-01").map((d) => d.date)).toEqual([
      "2026-12-31",
      "2027-01-01",
    ]);
    expect(tripDays("2028-02-28", "2028-03-01")).toHaveLength(3);
  });

  it("끝이 시작보다 앞이거나 날짜가 틀리면 비어 있다", () => {
    expect(tripDays("2027-03-16", "2027-03-14")).toEqual([]);
    expect(tripDays("", "2027-03-14")).toEqual([]);
    expect(tripDays("2027-02-30", "2027-03-01")).toEqual([]);
  });
});

describe("dayCount", () => {
  it("시작일과 끝일을 모두 센다", () => {
    expect(dayCount("2027-03-14", "2027-03-16")).toBe(3);
    expect(dayCount("2027-03-01", "2027-03-30")).toBe(30);
    expect(dayCount("2027-03-16", "2027-03-14")).toBe(0);
  });
});

describe("parseDate", () => {
  it("없는 날짜는 null이다", () => {
    expect(parseDate("2027-13-01")).toBeNull();
    expect(parseDate("2027-3-1")).toBeNull();
    expect(parseDate("2027-03-14")).toBe(Date.UTC(2027, 2, 14));
  });
});

describe("날짜 글", () => {
  it("요일을 붙인다", () => {
    expect(formatDate("2027-03-14")).toBe("3월 14일(일)");
  });

  it("같은 달이면 끝에 날만 쓴다", () => {
    expect(formatDateRange("2026-03-14", "2026-03-16")).toBe(
      "3월 14일(토) – 16일(월)",
    );
  });

  it("달이 바뀌면 끝에도 달을 쓴다", () => {
    expect(formatDateRange("2027-03-30", "2027-04-02")).toBe(
      "3월 30일(화) – 4월 2일(금)",
    );
  });

  it("해가 바뀌면 해를 쓴다", () => {
    expect(formatDateRange("2026-12-31", "2027-01-02")).toBe(
      "2026년 12월 31일(목) – 2027년 1월 2일(토)",
    );
  });

  it("하루짜리는 날짜 하나다", () => {
    expect(formatDateRange("2027-03-14", "2027-03-14")).toBe("3월 14일(일)");
  });
});

describe("formatMoment", () => {
  it("월, 일, 오전·오후, 시:분으로 쓴다", () => {
    expect(formatMoment(new Date(2026, 11, 15, 14, 5).getTime())).toBe(
      "12월 15일 오후 2:05",
    );
    expect(formatMoment(new Date(2026, 2, 1, 0, 30).getTime())).toBe(
      "3월 1일 오전 12:30",
    );
  });
});

describe("formatShortRange", () => {
  it("휴대폰 머리줄에 달/일로 짧게 쓴다", () => {
    expect(formatShortRange("2026-03-14", "2026-03-16")).toBe("3/14 – 3/16");
    expect(formatShortRange("2026-03-30", "2026-04-02")).toBe("3/30 – 4/2");
    expect(formatShortRange("2026-05-02", "2026-05-02")).toBe("5/2");
  });

  it("해가 바뀌면 둘 다 해를 쓰고, 날짜가 아니면 받은 글을 그대로 쓴다", () => {
    expect(formatShortRange("2026-12-31", "2027-01-02")).toBe(
      "2026/12/31 – 2027/1/2",
    );
    expect(formatShortRange("x", "2026-01-02")).toBe("x – 2026-01-02");
  });
});
