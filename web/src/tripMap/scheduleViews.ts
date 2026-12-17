// 하루 시간표(결정 0058)를 동선에 잇는다. 이동 시간은 화면 메모리에서 읽기만 한다. 부르지 않는다.
import type { Pin } from "../collab/pins";
import {
  buildSchedule,
  dayText,
  formatClock,
  formatMinutes,
  longDayText,
  missingText,
  momentText,
  stopText,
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
    stays: plan.stops.map((id) => byId.get(id)?.stayMinutes ?? null),
    legs: segments.legs,
    toLodging: endCounts(plan),
    endLeg: segments.end,
  };
}

/** 동선에 그릴 글 */
export interface ScheduleTexts {
  /** 장소마다 한 줄 */
  stops: (string | null)[];
  /** 장소마다 도착 시각만. 오늘 모드의 다음 장소 카드가 쓴다 */
  arrivals: (string | null)[];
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
  const day = moving ? dayText(start, schedule) : null;
  return {
    stops: schedule.stops.map((stop) => stopText(start, stop)),
    arrivals: schedule.stops.map(({ arrive }) =>
      start === null ? null : `${momentText(start, arrive)} 도착`,
    ),
    leave:
      start !== null && fromLodging && moving
        ? `${momentText(start, { minutes: 0, atLeast: false })} 출발`
        : null,
    lodging:
      start !== null && schedule.lodging && moving
        ? `${momentText(start, schedule.lodging)} 도착`
        : null,
    day,
    // 시작 시각이 없으면 이동 시간은 어차피 세지 않는다. 안 적은 곳만 알린다.
    missing:
      day === null
        ? null
        : missingText(
            start === null ? { ...schedule, unknownLegs: 0 } : schedule,
          ),
    long: moving ? longDayText(start, schedule) : null,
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
  const { staySum, unknownStays } = schedule;
  return {
    text:
      [
        start !== null && `${formatClock(start)} 시작`,
        staySum > 0 &&
          `머무는 시간 합 ${formatMinutes(staySum)}${unknownStays > 0 ? `(${unknownStays}곳 빼고)` : ""}`,
      ]
        .filter(Boolean)
        .join(" · ") || null,
    long: schedule.stops.length > 0 ? longDayText(start, schedule) : null,
  };
}
