// 하루 시간표(결정 0058, 0061)를 동선에 잇는다. 이동 시간은 화면 메모리에서 읽기만 한다. 부르지 않는다.
import type { Pin } from "../collab/pins";
import {
  arriveText,
  buildSchedule,
  dayText,
  formatClock,
  formatMinutes,
  lateText,
  longDayText,
  missingText,
  momentText,
  stayText,
  stopText,
  type Moment,
  type ScheduleInput,
} from "../trip/schedule";
import type { LegTime, TravelLeg } from "../trip/travelTime";
import { endCounts, type DayPlan, type PlanSegments } from "./routeViews";

/** 한 Day의 동선과 사람이 적은 시간을 계산에 넣을 모양으로 모은다. 장소 차례는 `plan.stops`와 같다 */
export function scheduleInput(
  plan: DayPlan,
  pins: readonly Pin[],
  segments: PlanSegments,
  start: number | null,
): ScheduleInput {
  const byId = new Map(pins.map((pin) => [pin.id, pin]));
  return {
    start,
    fromLodging: plan.start !== null,
    fixed: plan.stops.map((id) => byId.get(id)?.arriveAt ?? null),
    stays: plan.stops.map((id) => byId.get(id)?.stayMinutes ?? null),
    legs: segments.legs,
    toLodging: endCounts(plan),
    endLeg: segments.end,
  };
}

/** 줄 맨 앞의 시각 칸(결정 0063) */
export interface StopClock {
  /** "08:30" */
  time: string;
  /** 시각 아래의 작은 글. 사람이 적은 그날 시각이면 null이다 */
  tag: string | null;
  /** 사람이 적은 방문 시각 */
  fixed: boolean;
  /** 낭독기가 읽을 글. "방문 시각 08:30", "빨라도 10:00 도착" */
  full: string;
}

const DAY_MINUTES = 24 * 60;

function clockOf(
  { at, atLeast }: Moment,
  kind: "방문" | "도착" | "출발",
): StopClock {
  const fixed = kind === "방문";
  const clock = formatClock(at);
  const tags = [
    // "다음 날 00:40"의 앞말은 좁은 칸에서 시각 아래로 내린다.
    at >= DAY_MINUTES && clock.slice(0, clock.lastIndexOf(" ")),
    fixed ? null : atLeast ? "빨라도" : kind,
  ].filter(Boolean);
  return {
    time: clock.slice(-5),
    tag: tags.join(" ") || null,
    fixed,
    full: fixed
      ? `방문 시각 ${clock}`
      : `${momentText({ at, atLeast })} ${kind}`,
  };
}

/** 동선에 그릴 글 */
export interface ScheduleTexts {
  /** 장소마다 시각 칸. 모르거나 앞 줄보다 새로 아는 것이 없으면 null이다 */
  clocks: (StopClock | null)[];
  /** 장소마다 머무는 시간과 출발 시각 */
  stays: (string | null)[];
  /** 전날 밤 숙소에서 나서는 시각과 그날 밤 숙소에 도착하는 시각 */
  leaveClock: StopClock | null;
  lodgingClock: StopClock | null;
  /** 시각은 있는데 아는 시간이 없어 하루가 언제 끝나는지 적지 못한다 */
  bare: boolean;
  /** 장소마다 한 줄 */
  stops: (string | null)[];
  /** 장소마다 도착 시각만. 오늘 모드의 다음 장소 카드가 쓴다 */
  arrivals: (string | null)[];
  /** 장소마다 방문 시각에 못 맞추는 까닭. 맞추거나 방문 시각이 없으면 null이다 */
  late: (string | null)[];
  /** 적은 시각이 하나라도 있는지 */
  clocked: boolean;
  /** 전날 밤 숙소에서 나서는 시각 */
  leave: string | null;
  /** 그날 밤 숙소에 도착하는 시각 */
  lodging: string | null;
  /** 하루가 언제까지인지, 무엇을 빼고 셌는지 */
  day: string | null;
  missing: string | null;
  /** 하루가 길면 있다 */
  long: string | null;
}

export function scheduleTexts(
  input: ScheduleInput,
  timeOf: (leg: TravelLeg) => LegTime,
): ScheduleTexts {
  const { start, fromLodging, toLodging } = input;
  const schedule = buildSchedule(input, timeOf);
  // 갈 곳이 없는 날에는 적을 시각이 없다. 숙소에서 숙소로 옮기는 날은 있다.
  const moving = schedule.stops.length > 0 || (fromLodging && toLodging);
  const clocked = moving && schedule.end !== null;
  // 시작만 아는 날은 첫 줄에 이미 그 시각이 있다. 아래에 또 적지 않는다.
  const bare = clocked && schedule.end?.at === schedule.begin;
  const day = moving && !bare ? dayText(schedule) : null;
  const leaveClock =
    start !== null && fromLodging && moving
      ? clockOf({ at: start, atLeast: false }, "출발")
      : null;
  // 앞 줄과 같은 "빨라도"는 새로 아는 것이 없다. 되풀이하지 않는다.
  let before = fromLodging ? start : null;
  const clockAfter = (arrive: Moment | null): StopClock | null => {
    const known = arrive && !(arrive.atLeast && arrive.at === before);
    before = arrive?.at ?? before;
    return arrive && known ? clockOf(arrive, "도착") : null;
  };
  const clocks = schedule.stops.map(({ fixed, arrive }) => {
    if (fixed === null) {
      return clockAfter(arrive);
    }
    before = arrive?.at ?? fixed;
    return clockOf({ at: fixed, atLeast: false }, "방문");
  });
  return {
    clocks,
    stays: schedule.stops.map((stop, index) =>
      stayText(stop, clocks[index]?.tag?.includes("빨라도") ?? false),
    ),
    leaveClock,
    lodgingClock: moving ? clockAfter(schedule.lodging) : null,
    bare,
    stops: schedule.stops.map(stopText),
    arrivals: schedule.stops.map((stop) => {
      const text = arriveText(stop);
      return text && stop.fixed === null ? `계획 ${text}` : text;
    }),
    late: schedule.stops.map(({ late }) => late && lateText(late)),
    clocked,
    leave:
      start !== null && fromLodging && moving
        ? `${formatClock(start)} 출발`
        : null,
    lodging:
      schedule.lodging && moving
        ? `${momentText(schedule.lodging)} 도착`
        : null,
    day,
    // 시각을 하나도 모르면 이동 시간은 어차피 세지 않는다. 안 적은 곳만 알린다.
    missing:
      day === null
        ? null
        : missingText(
            clocked
              ? schedule
              : { unknownLegs: 0, unknownStays: schedule.blankStays },
          ),
    long: moving ? longDayText(schedule) : null,
  };
}

/**
 * 보드의 Day 칸 아래에 적을 글. 보드에는 이동 시간이 없어서 도착 시각을 적지 않는다.
 * 머무는 시간만 더해도 하루가 길면 알린다.
 */
export function boardDayTexts(
  plan: DayPlan,
  pins: readonly Pin[],
  start: number | null,
): { text: string | null; long: string | null } {
  const none: PlanSegments = { legs: [], end: null, complete: false };
  const schedule = buildSchedule(
    scheduleInput(plan, pins, none, start),
    () => ({
      kind: "unknown",
    }),
  );
  const { begin, staySum, blankStays } = schedule;
  // 첫 카드에 같은 방문 시각이 있으면 두 번 적지 않는다.
  const onCard = plan.start === null && schedule.stops[0]?.fixed === begin;
  return {
    text:
      [
        begin !== null && !onCard && `${formatClock(begin)} 시작`,
        staySum > 0 &&
          `머무는 시간 합 ${formatMinutes(staySum)}${blankStays > 0 ? `(${blankStays}곳 빼고)` : ""}`,
      ]
        .filter(Boolean)
        .join(" · ") || null,
    long: schedule.stops.length > 0 ? longDayText(schedule) : null,
  };
}

/** 보드의 카드에서 이름 앞에 적을 방문 시각. `08:30` 꼴이고, 적은 핀만 있다 */
export function visitTimes(
  stops: readonly string[],
  pins: readonly Pin[],
): Map<string, string> {
  const texts = new Map<string, string>();
  for (const { id, arriveAt } of pins) {
    if (arriveAt !== undefined && stops.includes(id)) {
      texts.set(id, formatClock(arriveAt));
    }
  }
  return texts;
}
