// 여행 기간을 Day 목록으로 바꾸고 날짜를 화면 글로 쓴다.
// 날짜는 API와 같은 `2027-01-10` 문자열이다. 시간대에 흔들리지 않게 UTC로 계산한다.

export interface TripDay {
  /** Day 번호. 1부터 센다. */
  number: number;
  /** `2027-01-10` 꼴 */
  date: string;
}

const DAY_MS = 86_400_000;
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `2027-01-10`을 UTC 자정의 밀리초로 바꾼다. 날짜가 아니면 null이다. */
export function parseDate(date: string): number | null {
  const match = DATE_PATTERN.exec(date);
  if (match === null) {
    return null;
  }
  const [, y, m, d] = match.map(Number) as [number, number, number, number];
  const ms = Date.UTC(y, m - 1, d);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return ms;
}

/** `days`일 뒤의 날짜. 날짜가 아니면 그대로 돌려준다 */
export function addDays(date: string, days: number): string {
  const ms = parseDate(date);
  return ms === null
    ? date
    : new Date(ms + days * DAY_MS).toISOString().slice(0, 10);
}

/** 시작일과 끝일을 모두 넣어 센 날 수. 날짜가 틀리거나 끝이 앞이면 0이다. */
export function dayCount(startDate: string, endDate: string): number {
  const start = parseDate(startDate);
  const end = parseDate(endDate);
  if (start === null || end === null || end < start) {
    return 0;
  }
  return Math.round((end - start) / DAY_MS) + 1;
}

/** 기간만큼 Day 1, Day 2…를 만든다. */
export function tripDays(startDate: string, endDate: string): TripDay[] {
  const start = parseDate(startDate);
  const count = dayCount(startDate, endDate);
  if (start === null) {
    return [];
  }
  return Array.from({ length: count }, (_, i) => ({
    number: i + 1,
    date: new Date(start + i * DAY_MS).toISOString().slice(0, 10),
  }));
}

interface DateParts {
  year: number;
  month: number;
  day: number;
  weekday: string;
}

function parts(date: string): DateParts | null {
  const ms = parseDate(date);
  if (ms === null) {
    return null;
  }
  const d = new Date(ms);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    weekday: WEEKDAYS[d.getUTCDay()] ?? "",
  };
}

/** `3월 14일(토)` */
export function formatDate(date: string): string {
  const p = parts(date);
  return p === null ? date : `${p.month}월 ${p.day}일(${p.weekday})`;
}

/**
 * `3월 14일(토) – 16일(월)`. 달이 바뀌면 끝에도 달을 쓰고, 해가 바뀌면 둘 다 해를 쓴다.
 * 하루짜리 여행은 날짜 하나만 쓴다.
 */
export function formatDateRange(startDate: string, endDate: string): string {
  const s = parts(startDate);
  const e = parts(endDate);
  if (s === null || e === null) {
    return `${startDate} – ${endDate}`;
  }
  if (startDate === endDate) {
    return formatDate(startDate);
  }
  if (s.year !== e.year) {
    return `${s.year}년 ${formatDate(startDate)} – ${e.year}년 ${formatDate(endDate)}`;
  }
  if (s.month !== e.month) {
    return `${formatDate(startDate)} – ${formatDate(endDate)}`;
  }
  return `${formatDate(startDate)} – ${e.day}일(${e.weekday})`;
}

/** `12월 15일 오후 2:05`. 이 기기의 시간대로 쓴다 */
export function formatMoment(ms: number): string {
  const d = new Date(ms);
  const hour = d.getHours();
  const half = hour < 12 ? "오전" : "오후";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const minute = String(d.getMinutes()).padStart(2, "0");
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${half} ${h12}:${minute}`;
}

/** N박째 밤의 날짜 글. N박째는 Day N의 밤이다 */
export function nightText(days: readonly TripDay[], night: number): string {
  const day = days.find((d) => d.number === night);
  return day ? `${night}박째 · ${formatDate(day.date)} 밤` : `${night}박째`;
}

/**
 * 휴대폰 머리줄의 짧은 기간 `3/14 – 3/16`. 하루짜리는 `3/14`다.
 * 해가 바뀌면 둘 다 해를 앞에 쓴다(`2026/12/31 – 2027/1/2`).
 */
export function formatShortRange(startDate: string, endDate: string): string {
  const s = parts(startDate);
  const e = parts(endDate);
  if (s === null || e === null) {
    return `${startDate} – ${endDate}`;
  }
  const short = (p: DateParts, withYear: boolean) =>
    `${withYear ? `${p.year}/` : ""}${p.month}/${p.day}`;
  if (startDate === endDate) {
    return short(s, false);
  }
  const withYear = s.year !== e.year;
  return `${short(s, withYear)} – ${short(e, withYear)}`;
}
