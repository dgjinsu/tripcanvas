import { describe, expect, it } from "vitest";
import type { ScheduleInput } from "../trip/schedule";
import type { PlanLeg } from "./routeViews";
import { scheduleTexts } from "./scheduleViews";

describe("줄 맨 앞의 시각 칸", () => {
  const texts = (over: Partial<ScheduleInput<PlanLeg>>) =>
    scheduleTexts(
      {
        start: null,
        fromLodging: false,
        fixed: over.stays?.map(() => null) ?? [],
        stays: [],
        legs: over.stays?.map(() => null) ?? [],
        toLodging: false,
        endLeg: null,
        ...over,
      },
      () => ({ kind: "unknown" }),
    );

  it("적은 방문 시각은 숫자만, 계산한 시각은 도착이나 빨라도를 붙인다", () => {
    const { clocks, stays } = texts({
      start: 600,
      fixed: [null, null, 1080],
      stays: [60, 30, 60],
    });
    expect(clocks).toEqual([
      { time: "10:00", tag: "도착", fixed: false, full: "10:00 도착" },
      { time: "11:00", tag: "빨라도", fixed: false, full: "빨라도 11:00 도착" },
      { time: "18:00", tag: null, fixed: true, full: "방문 시각 18:00" },
    ]);
    expect(stays).toEqual([
      "1시간 · 11:00 출발",
      "30분 · 11:30 출발",
      "1시간 · 19:00 출발",
    ]);
  });

  it("앞 줄과 같은 빨라도는 비운다. 새로 아는 시간이 더해지면 다시 적는다", () => {
    const { clocks, lodgingClock } = texts({
      fixed: [510, null, null, null],
      stays: [null, null, 60, null],
      toLodging: true,
    });
    expect(clocks.map((clock) => clock?.full ?? null)).toEqual([
      "방문 시각 08:30",
      null,
      null,
      "빨라도 09:30 도착",
    ]);
    expect(lodgingClock).toBeNull();
  });

  it("다음 날 시각은 숫자 아래에 다음 날이라고 적는다", () => {
    const { lodgingClock } = texts({
      fixed: [1380],
      stays: [120],
      toLodging: true,
    });
    expect(lodgingClock).toEqual({
      time: "01:00",
      tag: "다음 날 빨라도",
      fixed: false,
      full: "빨라도 다음 날 01:00 도착",
    });
  });

  it("숙소에서 나서는 시각을 적고, 늦으면 까닭을 준다", () => {
    const { leaveClock, late } = texts({
      start: 600,
      fromLodging: true,
      fixed: [540],
      stays: [null],
    });
    expect(leaveClock).toMatchObject({ time: "10:00", tag: "출발" });
    expect(late[0]).toContain("늦어요");
  });

  it("시각을 모르면 칸은 비고 머무는 시간만 적는다", () => {
    expect(texts({ stays: [60, null] })).toMatchObject({
      clocks: [null, null],
      stays: ["1시간 머물러요", null],
      leaveClock: null,
      lodgingClock: null,
      clocked: false,
    });
  });
});
