import { describe, expect, it } from "vitest";
import {
  buildSchedule,
  dayText,
  formatClock,
  formatMinutes,
  longDayText,
  missingText,
  parseClock,
  parseStay,
  stopText,
  type ScheduleInput,
} from "./schedule";
import type { LegTime, TravelLeg } from "./travelTime";

/** 구간마다 다른 자리를 준다. `times`의 차례와 같은 번호를 위도에 담는다 */
const leg = (n: number): TravelLeg => ({
  from: { lat: n, lng: 0 },
  to: { lat: n, lng: 1 },
});
const ok = (minutes: number): LegTime => ({
  kind: "ok",
  seconds: minutes * 60,
});

function schedule(
  stays: (number | null)[],
  times: (LegTime | null)[],
  rest: Partial<ScheduleInput> & { endTime?: LegTime | null } = {},
) {
  const { endTime, ...input } = rest;
  const all = [...times, endTime ?? null];
  return buildSchedule(
    {
      start: 600,
      fromLodging: false,
      stays,
      legs: times.map((time, n) => (time ? leg(n) : null)),
      toLodging: endTime !== undefined,
      endLeg: endTime ? leg(times.length) : null,
      ...input,
    },
    ({ from }) => all[from.lat]!,
  );
}
const rows = (day: ReturnType<typeof schedule>, start: number | null = 600) =>
  day.stops.map((stop) => stopText(start, stop));

describe("하루 더하기", () => {
  it("숙소에서 나서 숙소로 돌아온다", () => {
    const day = schedule([90, 120], [ok(16), ok(20)], {
      fromLodging: true,
      endTime: ok(30),
    });
    expect(rows(day)).toEqual([
      "10:16 도착 · 1시간 30분 · 11:46 출발",
      "12:06 도착 · 2시간 · 14:06 출발",
    ]);
    expect(dayText(600, day)).toBe("10:00부터 14:36까지");
    expect(day.lodging).toEqual({ minutes: 276, atLeast: false });
    expect(missingText(day)).toBeNull();
  });

  it("전날 숙소가 없으면 시작 시각은 첫 장소에 도착하는 시각이다", () => {
    const day = schedule([60], [null]);
    expect(rows(day)).toEqual(["10:00 도착 · 1시간 · 11:00 출발"]);
    expect(day.unknownLegs).toBe(0);
    expect(day.lodging).toBeNull();
    expect(dayText(600, day)).toBe("10:00부터 11:00까지");
  });

  it.each<[string, LegTime | null]>([
    ["위치를 모름", null],
    ["안 물어봄", { kind: "unknown" }],
    ["기다림", { kind: "loading" }],
    ["경로 없음", { kind: "none" }],
    ["실패", { kind: "failed" }],
  ])("모르는 구간 뒤는 모두 빨라도다: %s", (_, time) => {
    const day = schedule([60, 60, 60], [null, time, ok(10)]);
    expect(rows(day)).toEqual([
      "10:00 도착 · 1시간 · 11:00 출발",
      "빨라도 11:00 도착 · 1시간 · 12:00 출발",
      "빨라도 12:10 도착 · 1시간 · 13:10 출발",
    ]);
    expect(dayText(600, day)).toBe("10:00부터 빨라도 13:10까지");
    expect(missingText(day)).toBe("이동 시간 1구간을 빼고 셌어요.");
  });

  it("처음과 마지막 구간을 몰라도 센다", () => {
    const day = schedule([60], [{ kind: "none" }], {
      fromLodging: true,
      endTime: null,
    });
    expect(rows(day)).toEqual(["빨라도 10:00 도착 · 1시간 · 11:00 출발"]);
    expect(day.unknownLegs).toBe(2);
    expect(day.lodging).toEqual({ minutes: 60, atLeast: true });
  });

  it("머무는 시간을 안 적은 곳은 출발을 적지 않고, 그 뒤는 빨라도다", () => {
    const day = schedule([null, 0], [null, ok(10)]);
    expect(rows(day)).toEqual([
      "10:00 도착 · 시간 안 적음",
      "빨라도 10:10 도착 · 0분 · 10:10 출발",
    ]);
    expect(missingText(day)).toBe("머무는 시간 1곳을 빼고 셌어요.");
    expect(missingText({ unknownLegs: 2, unknownStays: 1 })).toBe(
      "이동 시간 2구간, 머무는 시간 1곳을 빼고 셌어요.",
    );
  });

  it("마지막 장소의 머무는 시간을 모르면 끝도 빨라도다", () => {
    expect(schedule([60, null], [null, ok(10)]).end).toEqual({
      minutes: 70,
      atLeast: true,
    });
  });

  it("같은 곳은 0분이고, 1분이 안 되는 구간은 1분이다. 줄에 적는 글과 같다", () => {
    const day = schedule(
      [10, 10, 10],
      [null, { kind: "same" }, { kind: "ok", seconds: 20 }],
    );
    expect(day.stops.map((stop) => stop.arrive.minutes)).toEqual([0, 10, 21]);
    expect(day.end.atLeast).toBe(false);
  });

  it("장소 없이 숙소만 옮기는 날과 숙소에 처음 가는 날", () => {
    const moving = schedule([], [], { fromLodging: true, endTime: ok(40) });
    expect(dayText(600, moving)).toBe("10:00부터 10:40까지");
    const arriving = schedule([], [], { endTime: null });
    expect(arriving.unknownLegs).toBe(0);
    expect(arriving.lodging).toEqual({ minutes: 0, atLeast: false });
  });

  it("시작 시각이 없으면 머무는 시간만 적는다", () => {
    const day = schedule([90, null], [null, null], { start: null });
    expect(rows(day, null)).toEqual(["1시간 30분 머물러요", null]);
    expect(dayText(null, day)).toBe("머무는 시간 합 1시간 30분");
    expect(dayText(null, schedule([null], [null]))).toBeNull();
  });

  it("아는 시간이 하나도 없으면 시작만 적는다", () => {
    const day = schedule([null, null], [null, { kind: "unknown" }]);
    expect(dayText(600, day)).toBe("10:00 시작");
    expect(missingText(day)).toContain("머무는 시간 2곳");
  });
});

describe("긴 하루", () => {
  const end = (minutes: number, atLeast = false) => ({
    end: { minutes, atLeast },
  });

  it("12시간과 자정은 넘어야 알린다", () => {
    expect(longDayText(600, end(720))).toBeNull();
    expect(longDayText(600, end(721))).toBe("하루가 길어요. 12시간을 넘어요.");
    expect(longDayText(1200, end(240))).toBeNull();
    expect(longDayText(1200, end(241))).toBe("하루가 길어요. 자정을 넘어요.");
    expect(longDayText(900, end(800))).toBe(
      "하루가 길어요. 12시간을 넘어요. 자정을 넘어요.",
    );
  });

  it("모르는 시간을 빼고도 넘으면 알린다. 시작 시각이 없어도 길이는 안다", () => {
    expect(longDayText(600, end(800, true))).toContain("12시간");
    expect(longDayText(null, end(800))).toBe("하루가 길어요. 12시간을 넘어요.");
    expect(longDayText(null, end(700))).toBeNull();
  });
});

describe("글로 바꾸고 읽기", () => {
  it("시각", () => {
    expect([0, 545, 1439, 1440, 1480, 2920].map(formatClock)).toEqual([
      "00:00",
      "09:05",
      "23:59",
      "다음 날 00:00",
      "다음 날 00:40",
      "2일 뒤 00:40",
    ]);
    expect(["00:00", "09:05", "23:59", "09:05:00"].map(parseClock)).toEqual([
      0, 545, 1439, 545,
    ]);
    expect(["", "24:00", "9:05", "12:60"].map(parseClock)).toEqual([
      null,
      null,
      null,
      null,
    ]);
  });

  it("머무는 시간", () => {
    expect([0, 30, 60, 90, 1440].map(formatMinutes)).toEqual([
      "0분",
      "30분",
      "1시간",
      "1시간 30분",
      "24시간",
    ]);
    const read: [string, number | null | undefined][] = [
      ["", null],
      ["  ", null],
      ["90", 90],
      ["90분", 90],
      ["1시간", 60],
      ["1시간 30분", 90],
      ["1시간30", 90],
      ["1.5시간", 90],
      ["2시간 반", 150],
      ["1:30", 90],
      ["0", 0],
      ["24시간", 1440],
      ["24시간 1분", undefined],
      ["1441", undefined],
      ["반", undefined],
      ["1.5", undefined],
      ["-5", undefined],
      ["점심", undefined],
      ["1:75", undefined],
    ];
    for (const [text, minutes] of read) {
      expect([text, parseStay(text)]).toEqual([text, minutes]);
    }
    for (const minutes of [0, 5, 60, 75, 1440]) {
      expect(parseStay(formatMinutes(minutes))).toBe(minutes);
    }
  });
});
