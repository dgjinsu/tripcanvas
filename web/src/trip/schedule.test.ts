import { describe, expect, it } from "vitest";
import {
  buildSchedule,
  dayText,
  formatClock,
  formatMinutes,
  lateText,
  longDayText,
  missingText,
  parseClock,
  parseStay,
  momentText,
  stayText,
  type ScheduleInput,
} from "./schedule";
import type { LegTime, ResolvedLegTime, TravelLeg } from "./travelTime";

/** 구간마다 다른 자리를 준다. `times`의 차례와 같은 번호를 위도에 담는다 */
const leg = (n: number): TravelLeg => ({
  from: { lat: n, lng: 0 },
  to: { lat: n, lng: 1 },
});
const ok = (minutes: number): ResolvedLegTime => ({
  kind: "ok",
  seconds: minutes * 60,
});

function schedule(
  stays: (number | null)[],
  times: (ResolvedLegTime | null)[],
  rest: Partial<ScheduleInput> & { endTime?: ResolvedLegTime | null } = {},
) {
  const { endTime, ...input } = rest;
  const all = [...times, endTime ?? null];
  return buildSchedule(
    {
      start: 600,
      fromLodging: false,
      fixed: stays.map(() => null),
      stays,
      legs: times.map((time, n) => (time ? leg(n) : null)),
      toLodging: endTime !== undefined,
      endLeg: endTime ? leg(times.length) : null,
      ...input,
    },
    ({ from }) => all[from.lat]!,
  );
}
/** 장소마다 시각과 머무는 시간을 한 줄로 적는다 */
const rows = (day: ReturnType<typeof schedule>) =>
  day.stops.map((stop) => {
    const { fixed, arrive } = stop;
    const clock =
      fixed !== null
        ? `방문 시각 ${formatClock(fixed)}`
        : arrive && `${momentText(arrive)} 도착`;
    const told = fixed === null && arrive?.atLeast === true;
    return [clock, stayText(stop, told)].filter(Boolean).join(" · ") || null;
  });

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
    expect(dayText(day)).toBe("10:00부터 14:36까지");
    expect(day.lodging).toEqual({ at: 876, atLeast: false });
    expect(missingText(day)).toBeNull();
  });

  it("전날 숙소가 없으면 시작 시각은 첫 장소에 도착하는 시각이다", () => {
    const day = schedule([60], [null]);
    expect(rows(day)).toEqual(["10:00 도착 · 1시간 · 11:00 출발"]);
    expect(day.unknownLegs).toBe(0);
    expect(day.lodging).toBeNull();
    expect(dayText(day)).toBe("10:00부터 11:00까지");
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
    expect(dayText(day)).toBe("10:00부터 빨라도 13:10까지");
    expect(missingText(day)).toBe("이동 시간 1구간을 빼고 셌어요.");
  });

  it("처음과 마지막 구간을 몰라도 센다", () => {
    const day = schedule([60], [{ kind: "none" }], {
      fromLodging: true,
      endTime: null,
    });
    expect(rows(day)).toEqual(["빨라도 10:00 도착 · 1시간 · 11:00 출발"]);
    expect(day.unknownLegs).toBe(2);
    expect(day.lodging).toEqual({ at: 660, atLeast: true });
  });

  it("머무는 시간을 안 적은 곳은 출발을 적지 않고, 그 뒤는 빨라도다", () => {
    const day = schedule([null, 0], [null, ok(10)]);
    expect(rows(day)).toEqual([
      "10:00 도착",
      "빨라도 10:10 도착 · 0분 · 10:10 출발",
    ]);
    expect(missingText(day)).toBe("머무는 시간 1곳을 빼고 셌어요.");
    expect(missingText({ unknownLegs: 2, unknownStays: 1 })).toBe(
      "이동 시간 2구간, 머무는 시간 1곳을 빼고 셌어요.",
    );
  });

  it("마지막 장소의 머무는 시간을 모르면 끝도 빨라도다", () => {
    expect(schedule([60, null], [null, ok(10)]).end).toEqual({
      at: 670,
      atLeast: true,
    });
  });

  it("같은 곳은 0분이고, 1분이 안 되는 구간은 1분이다. 줄에 적는 글과 같다", () => {
    const day = schedule(
      [10, 10, 10],
      [null, { kind: "same" }, { kind: "ok", seconds: 20 }],
    );
    expect(day.stops.map((stop) => stop.arrive?.at)).toEqual([600, 610, 621]);
    expect(day.end?.atLeast).toBe(false);
  });

  it("사람이 적은 구간 시간은 적은 분 그대로 센다(결정 0104)", () => {
    const day = schedule(
      [10, 10, 10],
      [
        null,
        { kind: "manual", minutes: 0, mode: null },
        { kind: "manual", minutes: 25, mode: "taxi" },
      ],
      { endTime: { kind: "manual", minutes: 5, mode: "walk" } },
    );
    expect(day.stops.map((stop) => stop.arrive?.at)).toEqual([600, 610, 645]);
    expect(day.end).toEqual({ at: 660, atLeast: false });
    expect(day.unknownLegs).toBe(0);
  });

  it("장소 없이 숙소만 옮기는 날과 숙소에 처음 가는 날", () => {
    const moving = schedule([], [], { fromLodging: true, endTime: ok(40) });
    expect(dayText(moving)).toBe("10:00부터 10:40까지");
    const arriving = schedule([], [], { endTime: null });
    expect(arriving.unknownLegs).toBe(0);
    expect(arriving.lodging).toEqual({ at: 600, atLeast: false });
  });

  it("시작 시각이 없으면 머무는 시간만 적는다", () => {
    const day = schedule([90, null], [null, null], { start: null });
    expect(rows(day)).toEqual(["1시간 30분 머물러요", null]);
    expect(dayText(day)).toBe("머무는 시간 합 1시간 30분");
    expect(dayText(schedule([null], [null], { start: null }))).toBeNull();
  });

  it("아는 시간이 하나도 없으면 시작만 적는다", () => {
    const day = schedule([null, null], [null, { kind: "unknown" }]);
    expect(dayText(day)).toBe("10:00 시작");
    expect(missingText(day)).toContain("머무는 시간 2곳");
  });
});

describe("방문 시각", () => {
  const unknown: LegTime = { kind: "unknown" };

  it("시작 시각이 없어도 적은 곳부터 시각이 나온다. 그 앞은 머무는 시간만 적는다", () => {
    const day = schedule([60, 60, 30], [null, ok(10), ok(20)], {
      start: null,
      fixed: [null, 720, null],
    });
    expect(rows(day)).toEqual([
      "1시간 머물러요",
      "방문 시각 12:00 · 1시간 · 13:00 출발",
      "13:20 도착 · 30분 · 13:50 출발",
    ]);
    expect(day.begin).toBeNull();
    expect(dayText(day)).toBe("13:50까지");
    expect(missingText(day)).toBeNull();
  });

  it("방문 시각만 적어도 된다. 머무는 시간을 안 적었다고 줄마다 적지 않는다", () => {
    const day = schedule([null, null], [null, unknown], {
      start: null,
      fixed: [600, 1080],
    });
    expect(rows(day)).toEqual(["방문 시각 10:00", "방문 시각 18:00"]);
    expect(dayText(day)).toBe("10:00부터 빨라도 18:00까지");
    expect(missingText(day)).toBe("머무는 시간 1곳을 빼고 셌어요.");
  });

  it("숙소에서 나서지 않으면 첫 장소의 방문 시각이 시작 시각보다 먼저다", () => {
    for (const start of [null, 600, 720]) {
      const day = schedule([60], [null], { start, fixed: [660] });
      expect(day.begin).toBe(660);
      expect(day.stops[0]?.late).toBeNull();
      expect(dayText(day)).toBe("11:00부터 12:00까지");
      expect(day.length).toBe(60);
    }
  });

  it("숙소에서 나서면 시작 시각부터 세고, 기다리는 시간도 하루에 넣는다", () => {
    const day = schedule([60], [ok(30)], {
      fromLodging: true,
      fixed: [720],
    });
    expect(dayText(day)).toBe("10:00부터 13:00까지");
    expect(day.length).toBe(180);
  });

  it("앞의 모르는 시간은 방문 시각 뒤로 넘어가지 않는다", () => {
    const day = schedule([null, 60, 30], [null, unknown, ok(10)], {
      fixed: [null, 780, null],
    });
    expect(rows(day)).toEqual([
      "10:00 도착",
      "방문 시각 13:00 · 1시간 · 14:00 출발",
      "14:10 도착 · 30분 · 14:40 출발",
    ]);
    expect(dayText(day)).toBe("10:00부터 14:40까지");
    expect(day.unknownLegs + day.unknownStays).toBe(0);
    expect(day.blankStays).toBe(1);
  });

  it("앞의 글에 쓰인 모르는 시간은 센다", () => {
    const day = schedule([60, 60, 60], [null, unknown, unknown], {
      fixed: [null, null, 1080],
    });
    expect(rows(day)[1]).toContain("빨라도 11:00 도착");
    expect(missingText(day)).toBe("이동 시간 1구간을 빼고 셌어요.");
  });

  it("앞 일정이 늦게 끝나면 얼마나 늦는지 알리고, 늦은 시각으로 이어 센다", () => {
    const day = schedule([120, 60, 0], [null, ok(20), ok(10)], {
      fixed: [null, 720, null],
    });
    expect(day.stops[1]?.late).toEqual({
      minutes: 20,
      atLeast: false,
      order: false,
    });
    expect(lateText(day.stops[1]!.late!)).toBe("앞 일정 때문에 20분 늦어요.");
    expect(rows(day).slice(1)).toEqual([
      "방문 시각 12:00 · 1시간 · 13:20 출발",
      "13:30 도착 · 0분 · 13:30 출발",
    ]);
  });

  it("모르는 시간을 빼고도 늦으면 적어도라고 한다", () => {
    const day = schedule([120, 60], [null, unknown], { fixed: [null, 700] });
    expect(lateText(day.stops[1]!.late!)).toBe(
      "앞 일정 때문에 적어도 20분 늦어요.",
    );
    expect(rows(day)[1]).toBe("방문 시각 11:40 · 1시간 · 빨라도 13:00 출발");
    expect(missingText(day)).toBe("이동 시간 1구간을 빼고 셌어요.");
  });

  it("딱 맞으면 늦지 않다", () => {
    const day = schedule([120, 60], [null, ok(20)], { fixed: [null, 740] });
    expect(day.stops[1]?.late).toBeNull();
  });

  it("앞 장소의 방문 시각보다 이르면 순서를 보라고 한다. 사이에 낀 곳이 있어도 같다", () => {
    const day = schedule(
      [null, null, null, null],
      [null, ok(1), ok(1), ok(1)],
      {
        start: null,
        fixed: [900, null, 600, 1020],
      },
    );
    expect(day.stops.map((stop) => stop.late?.order ?? null)).toEqual([
      null,
      null,
      true,
      null,
    ]);
    expect(lateText(day.stops[2]!.late!)).toBe(
      "앞 장소의 방문 시각보다 일러요. 순서를 확인해 주세요.",
    );
  });

  it("새벽 시각은 밤늦은 일정 뒤에 오면 다음 날이다", () => {
    const day = schedule([60, 60], [null, ok(10)], {
      start: null,
      fixed: [1380, 30],
    });
    expect(rows(day)[1]).toBe(
      "방문 시각 다음 날 00:30 · 1시간 · 다음 날 01:30 출발",
    );
    expect(day.stops[1]?.late).toBeNull();
    expect(longDayText(day)).toBe("하루가 길어요. 자정을 넘어요.");
    // 자정을 넘긴 뒤에도 같은 밤이다.
    const after = schedule([90, 60], [null, ok(10)], {
      start: null,
      fixed: [1380, 60],
    });
    expect(after.stops[1]?.fixed).toBe(1500);
    // 낮 일정 뒤의 새벽과 아침 시각은 순서가 어긋난 것이다.
    expect(
      schedule([60, 60], [null, ok(10)], { start: null, fixed: [660, 300] })
        .stops[1]?.late?.order,
    ).toBe(true);
    expect(
      schedule([60, 60], [null, ok(10)], { start: null, fixed: [1380, 540] })
        .stops[1]?.late?.order,
    ).toBe(true);
  });

  it("그날 밤 숙소 도착도 마지막 방문 시각부터 센다", () => {
    const day = schedule([60], [unknown], {
      start: null,
      fromLodging: true,
      fixed: [1080],
      endTime: ok(30),
    });
    expect(day.lodging).toEqual({ at: 1170, atLeast: false });
    expect(dayText(day)).toBe("19:30까지");
    expect(missingText(day)).toBeNull();
  });
});

describe("긴 하루", () => {
  it("12시간과 자정은 넘어야 알린다", () => {
    const day = (start: number | null, minutes: number, atLeast = false) => ({
      length: minutes,
      end: start === null ? null : { at: start + minutes, atLeast },
    });
    expect(longDayText(day(600, 720))).toBeNull();
    expect(longDayText(day(600, 721))).toBe("하루가 길어요. 12시간을 넘어요.");
    expect(longDayText(day(1200, 240))).toBeNull();
    expect(longDayText(day(1200, 241))).toBe("하루가 길어요. 자정을 넘어요.");
    expect(longDayText(day(900, 800))).toBe(
      "하루가 길어요. 12시간을 넘어요. 자정을 넘어요.",
    );
    // 모르는 시간을 빼고도 넘으면 알린다. 시작 시각이 없어도 길이는 안다.
    expect(longDayText(day(600, 800, true))).toContain("12시간");
    expect(longDayText(day(null, 800))).toBe("하루가 길어요. 12시간을 넘어요.");
    expect(longDayText(day(null, 700))).toBeNull();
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
