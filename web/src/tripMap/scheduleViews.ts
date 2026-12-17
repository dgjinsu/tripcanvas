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
    fixed: plan.stops.map((id) => byId.get(id)?.arriveAt ?? null),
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
  const day = moving ? dayText(schedule) : null;
  return {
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
