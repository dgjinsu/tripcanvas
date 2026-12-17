// 하루 시간표의 계산과 글(결정 0058, 0061). React와 Yjs 없이 계산만 한다.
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
  /** 장소마다 방문 시각(자정부터 센 분). 적지 않았으면 null이다 */
  fixed: readonly (number | null)[];
  /** 장소마다 머무는 시간(분). 적지 않았으면 null이다 */
  stays: readonly (number | null)[];
  /** 장소마다 앞에서 오는 구간. 두 자리 가운데 하나라도 위치를 모르면 null이다 */
  legs: readonly (TravelLeg | null)[];
  /** 그날 밤 숙소로 가는지 */
  toLodging: boolean;
  /** 그날 밤 숙소까지의 구간. 위치를 모르면 null이다 */
  endLeg: TravelLeg | null;
}

/** 그 Day의 자정부터 센 분. `atLeast`면 모르는 시간을 빼고 센 값이라 실제는 더 늦다 */
export interface Moment {
  at: number;
  atLeast: boolean;
}

/** 앞 일정 때문에 방문 시각에 못 맞춘다 */
export interface Late {
  minutes: number;
  /** 모르는 시간을 빼고도 이만큼 늦는다 */
  atLeast: boolean;
  /** 앞 장소의 방문 시각보다 이르다. 늦은 것이 아니라 순서가 어긋났을 수 있다 */
  order: boolean;
}

/** 시각은 시작 시각이나 방문 시각이 나오기 전까지 모두 null이다 */
export interface DaySchedule {
  stops: {
    /** 사람이 적은 방문 시각 */
    fixed: number | null;
    arrive: Moment | null;
    stay: number | null;
    /** 머무는 시간을 모르면 null이다 */
    depart: Moment | null;
    late: Late | null;
  }[];
  /** 하루를 시작하는 시각. 앞부분의 시각을 모르면 null이다 */
  begin: number | null;
  /** 그날 밤 숙소에 도착할 때. 숙소가 없으면 null이다 */
  lodging: Moment | null;
  /** 하루가 끝날 때 */
  end: Moment | null;
  /** 아는 시간만 더한 하루의 길이(분) */
  length: number;
  /** 적은 시각에서 빼고 센 구간 수 */
  unknownLegs: number;
  /** 적은 시각에서 빼고 센 장소 수. 다음 방문 시각에 맞춘 곳은 세지 않는다 */
  unknownStays: number;
  /** 머무는 시간을 적지 않은 장소 수 */
  blankStays: number;
  /** 적은 머무는 시간의 합(분) */
  staySum: number;
}

/** 이 시각 전의 방문 시각은 밤늦은 일정 뒤에 오면 다음 날로 본다 */
const DAWN_MINUTES = 6 * 60;

/** 구간의 분. 동선에 적는 글(`formatDuration`)과 같게 반올림해서 눈으로 더한 값과 맞는다 */
function legMinutes(time: LegTime): number | null {
  if (time.kind === "same") {
    return 0;
  }
  return time.kind === "ok" ? Math.max(1, Math.round(time.seconds / 60)) : null;
}

/** 앞 일정이 끝나는 때를 보고 방문 시각이 어느 날인지 정한다. 새벽 시각만 다음 날일 수 있다 */
function onDay(fixed: number, now: number): number {
  return fixed < DAWN_MINUTES && now - fixed > DAY_MINUTES / 2
    ? fixed + DAY_MINUTES * Math.round((now - fixed) / DAY_MINUTES)
    : fixed;
}

/**
 * 하루를 처음부터 끝까지 더한다. `timeOf`는 그 구간의 이동 시간이다. 부르지 않고 아는 값만 준다.
 * 방문 시각을 적은 곳에서는 그 시각부터 다시 센다. 앞의 모르는 시간은 그 뒤로 넘어가지 않는다.
 * 앞 일정이 방문 시각보다 늦게 끝나면 늦은 시각으로 이어 센다.
 */
export function buildSchedule(
  input: ScheduleInput,
  timeOf: (leg: TravelLeg) => LegTime,
): DaySchedule {
  // 숙소에서 나서지 않으면 첫 장소가 하루의 시작이다. 거기에 방문 시각이 있으면 시작 시각보다 먼저다.
  const begin = (input.fromLodging ? null : input.fixed[0]) ?? input.start;
  let at = begin;
  let length = 0;
  let atLeast = false;
  /** 아직 적은 시각에 쓰이지 않은 모르는 시간 */
  let legs = 0;
  let blanks = 0;
  let unknownLegs = 0;
  let unknownStays = 0;
  let blankStays = 0;
  let staySum = 0;
  let lastFixed: number | null = null;

  const add = (minutes: number) => {
    length += minutes;
    if (at !== null) {
      at += minutes;
    }
  };
  const now = (): Moment | null => {
    if (at === null) {
      return null;
    }
    unknownLegs += legs;
    unknownStays += blanks;
    legs = blanks = 0;
    return { at, atLeast };
  };
  const travel = (leg: TravelLeg | null) => {
    const took = leg && legMinutes(timeOf(leg));
    if (took === null) {
      legs += 1;
      atLeast = true;
    } else {
      add(took);
    }
  };
  /** 방문 시각에 맞춘다. 늦으면 얼마나 늦는지 돌려준다 */
  const meet = (clock: number): { fixed: number; late: Late | null } => {
    const fixed = at === null ? clock : onDay(clock, at);
    const order = lastFixed !== null && fixed < lastFixed;
    lastFixed = Math.max(fixed, lastFixed ?? fixed);
    if (at !== null && at > fixed) {
      return { fixed, late: { minutes: at - fixed, atLeast, order } };
    }
    length += at === null ? 0 : fixed - at;
    at = fixed;
    atLeast = false;
    legs = blanks = 0;
    return { fixed, late: null };
  };

  const stops = input.stays.map((stay, index) => {
    if (index > 0 || input.fromLodging) {
      travel(input.legs[index] ?? null);
    }
    const clock = input.fixed[index] ?? null;
    const { fixed, late } =
      clock === null ? { fixed: null, late: null } : meet(clock);
    const arrive = now();
    if (stay === null) {
      blankStays += 1;
      blanks += 1;
      atLeast = true;
      return { fixed, arrive, stay, depart: null, late };
    }
    add(stay);
    staySum += stay;
    return { fixed, arrive, stay, depart: now(), late };
  });
  if (input.toLodging && (stops.length > 0 || input.fromLodging)) {
    travel(input.endLeg);
  }
  const end = now();
  return {
    stops,
    begin,
    lodging: input.toLodging ? end : null,
    end,
    length,
    unknownLegs,
    unknownStays,
    blankStays,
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

/** 모르는 시간을 뺐으면 "빨라도"를 앞에 붙인다 */
export function momentText({ at, atLeast }: Moment): string {
  return `${atLeast ? "빨라도 " : ""}${formatClock(at)}`;
}

/** 방문 시각이 있으면 그것을, 없으면 계산한 도착 시각을 적는다. 시각을 모르면 null이다 */
export function arriveText({
  fixed,
  arrive,
}: Pick<DaySchedule["stops"][number], "fixed" | "arrive">): string | null {
  if (fixed !== null) {
    return `방문 시각 ${formatClock(fixed)}`;
  }
  return arrive && `${momentText(arrive)} 도착`;
}

/**
 * 시각 칸 옆에 적는 글. 머무는 시간과 출발 시각이다. 적을 것이 없으면 null이다.
 * `told`는 시각 칸에 이미 "빨라도"가 보인다는 뜻이다. 한 줄에 두 번 적지 않는다.
 */
export function stayText(
  { stay, depart }: Pick<DaySchedule["stops"][number], "stay" | "depart">,
  told: boolean,
): string | null {
  if (stay === null) {
    return null;
  }
  if (depart === null) {
    return `${formatMinutes(stay)} 머물러요`;
  }
  return [
    formatMinutes(stay),
    `${told ? formatClock(depart.at) : momentText(depart)} 출발`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** 장소 한 줄의 글. 시각을 모르면 머무는 시간만, 그것도 없으면 null이다 */
export function stopText(stop: DaySchedule["stops"][number]): string | null {
  const { fixed, stay, depart } = stop;
  const arrive = arriveText(stop);
  if (arrive === null) {
    return stay === null ? null : `${formatMinutes(stay)} 머물러요`;
  }
  return [
    arrive,
    stay !== null
      ? formatMinutes(stay)
      : fixed === null
        ? "시간 안 적음"
        : null,
    // 계산한 도착이면 바로 앞에 "빨라도"가 있다. 한 줄에 두 번 적지 않는다.
    depart &&
      `${fixed === null ? formatClock(depart.at) : momentText(depart)} 출발`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** 방문 시각에 못 맞추는 까닭 */
export function lateText({ minutes, atLeast, order }: Late): string {
  return order
    ? "앞 장소의 방문 시각보다 일러요. 순서를 확인해 주세요."
    : `앞 일정 때문에 ${atLeast ? "적어도 " : ""}${formatMinutes(minutes)} 늦어요.`;
}

/** 하루가 언제까지인지. 시각을 모르면 머무는 시간의 합이다. 적을 것이 없으면 null이다 */
export function dayText({ begin, end, staySum }: DaySchedule): string | null {
  if (end === null) {
    return staySum > 0 ? `머무는 시간 합 ${formatMinutes(staySum)}` : null;
  }
  if (begin === null) {
    return `${momentText(end)}까지`;
  }
  // 아는 시간이 하나도 없으면 "10:00부터 빨라도 10:00까지"가 된다. 시작만 적는다.
  return end.at === begin
    ? `${formatClock(begin)} 시작`
    : `${formatClock(begin)}부터 ${momentText(end)}까지`;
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
export function longDayText({
  end,
  length,
}: Pick<DaySchedule, "end" | "length">): string | null {
  const reasons = [
    length > LONG_DAY_MINUTES && "12시간을 넘어요",
    end !== null && end.at > DAY_MINUTES && "자정을 넘어요",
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
