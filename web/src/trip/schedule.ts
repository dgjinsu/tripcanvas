// 하루 시간표의 계산과 글(결정 0058). React와 Yjs 없이 계산만 한다.
// 도착과 출발 시각은 저장하지 않는다. 사람이 적은 시각과 화면이 아는 이동 시간으로 그때그때 만든다.
// 모르는 시간은 어림하지 않는다. 빼고 더한 뒤 "빨라도"를 붙인다.
import type { LegTime, TravelLeg } from "./travelTime";

/** 하루가 이보다 길면 알린다(분) */
export const LONG_DAY_MINUTES = 12 * 60;

const DAY_MINUTES = 24 * 60;

export interface ScheduleInput {
  /** 시작 시각(자정부터 센 분). 적지 않았으면 null이다 */
  start: number | null;
  /** 전날 밤 숙소에서 나서는지. 아니면 시작 시각은 첫 장소에 도착하는 시각이다 */
  fromLodging: boolean;
  /** 장소마다 머무는 시간(분). 적지 않았으면 null이다 */
  stays: readonly (number | null)[];
  /** 장소마다 앞에서 오는 구간. 두 자리 가운데 하나라도 위치를 모르면 null이다 */
  legs: readonly (TravelLeg | null)[];
  /** 그날 밤 숙소로 가는지 */
  toLodging: boolean;
  /** 그날 밤 숙소까지의 구간. 위치를 모르면 null이다 */
  endLeg: TravelLeg | null;
}

/** 하루의 시작에서 센 분. `atLeast`면 모르는 시간을 빼고 센 값이라 실제는 더 늦다 */
export interface Moment {
  minutes: number;
  atLeast: boolean;
}

export interface DaySchedule {
  stops: {
    arrive: Moment;
    stay: number | null;
    /** 머무는 시간을 모르면 null이다 */
    depart: Moment | null;
  }[];
  /** 그날 밤 숙소에 도착할 때. 숙소가 없으면 null이다 */
  lodging: Moment | null;
  /** 하루가 끝날 때. 길이이기도 하다 */
  end: Moment;
  /** 시간을 모르는 구간 수 */
  unknownLegs: number;
  /** 머무는 시간을 적지 않은 장소 수 */
  unknownStays: number;
  /** 적은 머무는 시간의 합(분) */
  staySum: number;
}

/** 구간의 분. 동선에 적는 글(`formatDuration`)과 같게 반올림해서 눈으로 더한 값과 맞는다 */
function legMinutes(time: LegTime): number | null {
  if (time.kind === "same") {
    return 0;
  }
  return time.kind === "ok" ? Math.max(1, Math.round(time.seconds / 60)) : null;
}

/** 하루를 처음부터 끝까지 더한다. `timeOf`는 그 구간의 이동 시간이다. 부르지 않고 아는 값만 준다 */
export function buildSchedule(
  input: ScheduleInput,
  timeOf: (leg: TravelLeg) => LegTime,
): DaySchedule {
  let minutes = 0;
  let unknownLegs = 0;
  let unknownStays = 0;
  let staySum = 0;
  const now = (): Moment => ({
    minutes,
    atLeast: unknownLegs + unknownStays > 0,
  });
  const travel = (leg: TravelLeg | null) => {
    const took = leg && legMinutes(timeOf(leg));
    if (took === null) {
      unknownLegs += 1;
    } else {
      minutes += took;
    }
  };

  const stops = input.stays.map((stay, index) => {
    if (index > 0 || input.fromLodging) {
      travel(input.legs[index] ?? null);
    }
    const arrive = now();
    if (stay === null) {
      unknownStays += 1;
      return { arrive, stay, depart: null };
    }
    minutes += stay;
    staySum += stay;
    return { arrive, stay, depart: now() };
  });
  if (input.toLodging && (stops.length > 0 || input.fromLodging)) {
    travel(input.endLeg);
  }
  return {
    stops,
    lodging: input.toLodging ? now() : null,
    end: now(),
    unknownLegs,
    unknownStays,
    staySum,
  };
}

/** "30분", "1시간 30분". 0이면 "0분"이다 */
export function formatMinutes(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return (
    [hours > 0 && `${hours}시간`, rest > 0 && `${rest}분`]
      .filter(Boolean)
      .join(" ") || "0분"
  );
}

/** "09:05", "다음 날 00:40". 이틀 뒤부터는 "2일 뒤 00:40"이다 */
export function formatClock(minutes: number): string {
  const days = Math.floor(minutes / DAY_MINUTES);
  const rest = minutes % DAY_MINUTES;
  const clock = [Math.floor(rest / 60), rest % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
  return days === 0
    ? clock
    : `${days === 1 ? "다음 날" : `${days}일 뒤`} ${clock}`;
}

/** 시작 시각에 더한 시각. 모르는 시간을 뺐으면 "빨라도"를 앞에 붙인다 */
export function momentText(start: number, moment: Moment): string {
  return `${moment.atLeast ? "빨라도 " : ""}${formatClock(start + moment.minutes)}`;
}

/** 장소 한 줄의 글. 시작 시각이 없으면 머무는 시간만, 그것도 없으면 null이다 */
export function stopText(
  start: number | null,
  { arrive, stay, depart }: DaySchedule["stops"][number],
): string | null {
  if (start === null) {
    return stay === null ? null : `${formatMinutes(stay)} 머물러요`;
  }
  return [
    `${momentText(start, arrive)} 도착`,
    stay === null ? "시간 안 적음" : formatMinutes(stay),
    // 바로 앞의 도착에 "빨라도"가 있다. 한 줄에 두 번 적지 않는다.
    depart && `${formatClock(start + depart.minutes)} 출발`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** 하루가 언제까지인지. 시작 시각이 없으면 머무는 시간의 합이다. 적을 것이 없으면 null이다 */
export function dayText(
  start: number | null,
  { end, staySum }: DaySchedule,
): string | null {
  if (start !== null) {
    // 아는 시간이 하나도 없으면 "10:00부터 빨라도 10:00까지"가 된다. 시작만 적는다.
    if (end.minutes === 0) {
      return `${formatClock(start)} 시작`;
    }
    return `${formatClock(start)}부터 ${momentText(start, end)}까지`;
  }
  return staySum > 0 ? `머무는 시간 합 ${formatMinutes(staySum)}` : null;
}

/** 빼고 센 시간. 없으면 null이다 */
export function missingText({
  unknownLegs,
  unknownStays,
}: Pick<DaySchedule, "unknownLegs" | "unknownStays">): string | null {
  const parts = [
    unknownLegs > 0 && `이동 시간 ${unknownLegs}구간`,
    unknownStays > 0 && `머무는 시간 ${unknownStays}곳`,
  ].filter(Boolean);
  return parts.length > 0 ? `${parts.join(", ")}을 빼고 셌어요.` : null;
}

/**
 * 하루가 길면 알리는 글. 모르는 시간을 빼고도 넘으면 알린다. 더하면 더 길어지기 때문이다.
 * 넘지 않았을 때 괜찮다고 하지 않는다. 아직 모르는 시간이 있을 수 있다.
 */
export function longDayText(
  start: number | null,
  { end }: Pick<DaySchedule, "end">,
): string | null {
  const reasons = [
    end.minutes > LONG_DAY_MINUTES && "12시간을 넘어요",
    start !== null && start + end.minutes > DAY_MINUTES && "자정을 넘어요",
  ].filter(Boolean);
  return reasons.length > 0 ? `하루가 길어요. ${reasons.join(". ")}.` : null;
}

/** `<input type="time">`의 값 "09:05"를 분으로 바꾼다. 시각이 아니면 null이다 */
export function parseClock(text: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)/.exec(text);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/**
 * 사람이 적은 머무는 시간을 분으로 바꾼다. "90", "90분", "1시간 30분", "1.5시간", "2시간 반", "1:30"을 받는다.
 * 빈 글은 null(시간을 지운다)이다. 읽을 수 없거나 하루(1440분)를 넘으면 undefined다.
 */
export function parseStay(text: string): number | null | undefined {
  const cleaned = text.replace(/\s/g, "");
  if (cleaned === "") {
    return null;
  }
  const colon = /^(\d{1,2}):([0-5]\d)$/.exec(cleaned);
  const words =
    /^(?:(\d+(?:\.\d+)?)시간)?(?:(\d+)분?|(반))?$/.exec(cleaned) ?? null;
  let minutes: number;
  if (colon) {
    minutes = Number(colon[1]) * 60 + Number(colon[2]);
  } else if (words && (words[1] !== undefined || words[2] !== undefined)) {
    minutes =
      Math.round(Number(words[1] ?? 0) * 60) +
      Number(words[2] ?? 0) +
      (words[3] ? 30 : 0);
  } else {
    return undefined;
  }
  return minutes <= DAY_MINUTES ? minutes : undefined;
}
