// 해외 장소의 영업시간(OSM `opening_hours` 태그)을 읽고, 그날 여는 때와 방문 시각의 경고 글을 만든다(결정 0105).
// 글 읽기는 opening_hours.js(LGPL-3.0)에 맡긴다. 크기가 커서 영업시간을 받은 뒤에만 따로 불러온다.
//
// 시각은 모두 그 Day의 자정부터 센 분이다. 하루 시간표(trip/schedule.ts)와 같다.
// 여행지 시간대로 바꾸지 않는다. 라이브러리에 기기의 달력으로 그 날짜의 벽시계 시각을 묻고, 날짜 차이와 시·분만 읽는다.
// 해 뜨는 때처럼 진짜 시각이 필요한 글은 세지 않고 그대로 보여 준다.
import type OpeningHours from "opening_hours";
import { formatDate, type TripDay } from "./days";
import { formatClock, type Moment } from "./schedule";

const DAY = 24 * 60;

/** opening_hours.js의 생성자 */
export type HoursParser = typeof OpeningHours;

let parser: Promise<HoursParser> | null = null;

/** 라이브러리를 한 번만 불러온다. 실패하면 다음에 다시 부른다 */
export function loadHoursParser(): Promise<HoursParser> {
  parser ??= import("opening_hours").then(
    (module) => module.default,
    (error: unknown) => {
      parser = null;
      throw error;
    },
  );
  return parser;
}

/** 여는 때. `from`이 음수면 전날부터 이어진 것이다 */
export interface OpenSpan {
  from: number;
  to: number;
  /** 열지 모른다. "예약하면", 닫는 시각을 적지 않은 것 따위다 */
  unknown: boolean;
}

/** 읽은 영업시간 */
export interface PlaceHours {
  /** OSM에 적힌 글 그대로 */
  text: string;
  /** 그날(`2027-03-14`)의 전날부터 다음 날까지 여는 때. 셀 수 없는 글이면 null이다 */
  spans: (date: string) => OpenSpan[] | null;
}

/** 해와 달린 시각. 기기와 여행지의 시간대가 다르면 틀리게 세서 세지 않는다 */
const SUN_WORDS = /sunrise|sunset|dawn|dusk/i;

/**
 * 영업시간 글을 읽는다. `country`는 공휴일(PH)을 찾는 데 쓰는 나라 코드다.
 * 읽지 못하는 글, 해와 달린 글, 그 나라의 공휴일을 모르는 글이면 `spans`가 null이다.
 */
export function readHours(
  Parser: HoursParser,
  text: string,
  country: string,
): PlaceHours {
  const none: PlaceHours = { text, spans: () => null };
  if (SUN_WORDS.test(text)) {
    return none;
  }
  let hours: OpeningHours;
  try {
    // 0은 시간 범위만 받는 방식이다. 주(state)는 모른다. 주마다 다른 공휴일을 쓰는 글이면 세다가 던진다.
    hours = new Parser(
      text,
      { address: { country_code: country.toLowerCase(), state: "" } },
      0,
    );
  } catch {
    return none;
  }
  const byDate = new Map<string, OpenSpan[] | null>();
  return {
    text,
    spans: (date) => {
      if (!byDate.has(date)) {
        byDate.set(date, daySpans(hours, date));
      }
      return byDate.get(date) ?? null;
    },
  };
}

function daySpans(hours: OpeningHours, date: string): OpenSpan[] | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) {
    return null;
  }
  const [year, month, day] = [match[1], match[2], match[3]].map(Number) as [
    number,
    number,
    number,
  ];
  const midnight = new Date(year, month - 1, day);
  let found: [Date, Date, boolean, string | undefined][];
  try {
    found = hours.getOpenIntervals(
      new Date(year, month - 1, day - 1),
      new Date(year, month - 1, day + 2),
    );
  } catch {
    return null;
  }
  return merge(
    found.map(([from, to, unknown]) => ({
      from: minutesFrom(midnight, from),
      to: minutesFrom(midnight, to),
      unknown,
    })),
  );
}

/** 날짜 차이와 벽시계의 시·분으로 센다. 기기 시간대의 서머타임이 끼어도 한 시간 밀리지 않는다 */
function minutesFrom(midnight: Date, at: Date): number {
  const days = Math.round(
    (Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) -
      Date.UTC(
        midnight.getFullYear(),
        midnight.getMonth(),
        midnight.getDate(),
      )) /
      (DAY * 60_000),
  );
  return days * DAY + at.getHours() * 60 + at.getMinutes();
}

/** 이어진 때를 하나로 잇는다. "11:00-02:00"이 자정에서 끊겨 와도 한 번이다 */
function merge(spans: readonly OpenSpan[]): OpenSpan[] {
  const merged: OpenSpan[] = [];
  for (const span of [...spans].sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1);
    if (last && span.from <= last.to && span.unknown === last.unknown) {
      last.to = Math.max(last.to, span.to);
    } else if (span.to > span.from) {
      merged.push({ ...span });
    }
  }
  return merged;
}

/** 이날 여는 때가 하나도 없다 */
export const CLOSED_TEXT = "문을 열지 않아요";

/**
 * 그날 여는 때의 글. "09:00~18:00", "11:00~다음 날 02:00", "24시간", "문을 열지 않아요".
 * 전날부터 이어진 때는 전날의 것이라 적지 않는다. 열지 모르는 때는 뒤에 "(확인 필요)"를 붙인다.
 */
export function spansText(spans: readonly OpenSpan[]): string {
  const allDay = spans.find((span) => span.from <= 0 && span.to >= DAY);
  if (allDay) {
    return allDay.unknown ? "24시간(확인 필요)" : "24시간";
  }
  const shown = spans.filter((span) => span.from >= 0 && span.from < DAY);
  if (shown.length === 0) {
    return CLOSED_TEXT;
  }
  return shown
    .map(
      (span) =>
        `${formatClock(span.from)}~${endClock(span.to)}${span.unknown ? "(확인 필요)" : ""}`,
    )
    .join(", ");
}

/** 닫는 시각. 자정은 그날의 "24:00"으로 쓴다 */
function endClock(to: number): string {
  return to > 0 && to % DAY === 0
    ? formatClock(to - DAY).replace("00:00", "24:00")
    : formatClock(to);
}

/** 핀 카드에 적을 영업시간 */
export interface HoursSummary {
  /** 첫 줄. 셀 수 없는 글이면 OSM에 적힌 글 그대로다 */
  main: string;
  /** 여행 날짜마다. 셀 수 없거나 하루뿐이면 비어 있다 */
  days: { label: string; text: string }[];
  /** 셀 수 없어 글을 그대로 보여 준다 */
  raw: boolean;
}

/** `pinDay`는 핀을 둔 Day다. 있으면 그날을 첫 줄에 쓴다 */
export function hoursSummary(
  hours: PlaceHours,
  days: readonly TripDay[],
  pinDay: number | null,
): HoursSummary {
  const texts: string[] = [];
  for (const day of days) {
    const spans = hours.spans(day.date);
    if (spans === null) {
      return { main: hours.text, days: [], raw: true };
    }
    texts.push(spansText(spans));
  }
  const rows = days.map((day, index) => ({
    label: `Day ${day.number} · ${formatDate(day.date)}`,
    text: texts[index] ?? CLOSED_TEXT,
  }));
  const picked = rows[days.findIndex((day) => day.number === pinDay)];
  const same = texts.every((text) => text === texts[0]);
  let main: string;
  if (picked) {
    main = `${picked.label}: ${picked.text}`;
  } else if (rows.length === 1 && rows[0]) {
    main = `${rows[0].label}: ${rows[0].text}`;
  } else if (same && texts[0] !== undefined) {
    main =
      texts[0] === CLOSED_TEXT
        ? "여행 기간에는 문을 열지 않아요"
        : `여행 기간 내내 ${texts[0]}`;
  } else {
    main = "날마다 달라요";
  }
  return { main, days: rows.length > 1 ? rows : [], raw: false };
}

/**
 * 도착이나 머무는 때가 영업시간 밖이면 알릴 글. 맞거나 알 수 없으면 null이다.
 * 도착 시각을 모르면 그날 문을 열지 않을 때만 알린다.
 * "빨라도" 도착이면 실제는 더 늦다. 그날 그 뒤로 여는 때가 하나도 없을 때만 알린다.
 */
export function hoursWarning(
  spans: readonly OpenSpan[],
  arrive: Moment | null,
  depart: Moment | null,
): string | null {
  const onDay = spans.filter((span) => span.to > 0 && span.from < DAY);
  if (onDay.length === 0) {
    return `이날은 ${CLOSED_TEXT}.`;
  }
  // 이틀 뒤까지는 묻지 않았다. 모르는 것은 알리지 않는다.
  if (arrive === null || arrive.at < 0 || arrive.at >= 2 * DAY) {
    return null;
  }
  const at = arrive.at;
  const hoursNote = `영업 ${spansText(spans)}`;
  if (arrive.atLeast) {
    return onDay.some((span) => span.to > at)
      ? null
      : `빨라도 ${formatClock(at)}에 닿아요. 그때는 문을 닫은 뒤예요(${hoursNote}).`;
  }
  const inside = spans.find((span) => span.from <= at && at < span.to);
  if (!inside) {
    const next = onDay.find((span) => span.from > at);
    return next
      ? `도착할 때 아직 열지 않아요. ${formatClock(next.from)}에 열어요.`
      : `도착할 때 문을 닫은 뒤예요(${hoursNote}).`;
  }
  if (!inside.unknown && depart !== null && depart.at > inside.to) {
    return `머무는 동안 ${endClock(inside.to)}에 문을 닫아요.`;
  }
  return null;
}
