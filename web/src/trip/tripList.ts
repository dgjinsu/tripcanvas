import { dayCount, formatDateRange, parseDate } from "./days";
import { tripTimeZone, zonedDate, type ZonedTrip } from "./timeZones";

// 내 여행 목록의 계산. 다가오는 여행과 지난 여행을 나누고, 카드에 쓸 글을 만든다.

const DAY_MS = 86_400_000;

/**
 * 그 여행의 오늘 날짜를 `2027-01-10` 꼴로. 여행지의 시간대로 센다(결정 0095).
 * 기기 시간대는 보지 않는다. 국내 여행은 한국 날짜다.
 */
export function tripToday(trip: ZonedTrip, now: number): string {
  return zonedDate(now, tripTimeZone(trip));
}

export type TripTiming =
  | { kind: "upcoming"; daysLeft: number }
  | { kind: "ongoing"; dayNumber: number }
  | { kind: "past" };

/** 오늘을 기준으로 여행이 다가오는지, 하는 중인지, 지났는지 */
export function tripTiming(
  startDate: string,
  endDate: string,
  today: string,
): TripTiming {
  const start = parseDate(startDate);
  const end = parseDate(endDate);
  const now = parseDate(today);
  if (start === null || end === null || now === null) {
    return { kind: "past" };
  }
  if (now < start) {
    return { kind: "upcoming", daysLeft: Math.round((start - now) / DAY_MS) };
  }
  if (now <= end) {
    return {
      kind: "ongoing",
      dayNumber: Math.round((now - start) / DAY_MS) + 1,
    };
  }
  return { kind: "past" };
}

/** 이보다 멀면 날 수로 세지 않는다 */
const FAR_DAYS = 100;

/** 먼 날은 어림해 쓴다. `약 4개월 뒤`, `약 3년 뒤` */
function farText(days: number): string {
  const months = Math.round(days / 30.44);
  return months < 12
    ? `약 ${months}개월 뒤`
    : `약 ${Math.round(days / 365.25)}년 뒤`;
}

/** `D-12`, `약 3년 뒤`, `내일 출발`, `여행 중 · Day 2`, `지난 여행` */
export function formatTiming(timing: TripTiming): string {
  switch (timing.kind) {
    case "upcoming":
      return timing.daysLeft === 1
        ? "내일 출발"
        : timing.daysLeft > FAR_DAYS
          ? farText(timing.daysLeft)
          : `D-${timing.daysLeft}`;
    case "ongoing":
      return `여행 중 · Day ${timing.dayNumber}`;
    case "past":
      return "지난 여행";
  }
}

/** 카드의 기간. 올해가 아니면 앞에 해를 쓴다(`2030년 5월 3일(금) – 5일(일)`) */
export function formatTripDates(
  startDate: string,
  endDate: string,
  today: string,
): string {
  const range = formatDateRange(startDate, endDate);
  const year = startDate.slice(0, 4);
  // 해를 넘기는 기간에는 이미 해가 있다.
  return year === today.slice(0, 4) || year !== endDate.slice(0, 4)
    ? range
    : `${year}년 ${range}`;
}

/** `2박 3일`, 하루면 `당일치기` */
export function formatNightsDays(startDate: string, endDate: string): string {
  const days = dayCount(startDate, endDate);
  if (days <= 1) {
    return "당일치기";
  }
  return `${days - 1}박 ${days}일`;
}

interface Dated extends ZonedTrip {
  startDate: string;
  endDate: string;
}

/**
 * 다가오는 여행(하는 중 포함)은 출발이 가까운 순서, 지난 여행은 최근에 다녀온 순서다.
 * 날짜가 같으면 받은 순서를 지킨다. 지났는지는 여행마다 그 여행지의 오늘로 본다.
 */
export function splitTrips<T extends Dated>(
  trips: readonly T[],
  now: number,
): { upcoming: T[]; past: T[] } {
  const upcoming: T[] = [];
  const past: T[] = [];
  for (const trip of trips) {
    const timing = tripTiming(
      trip.startDate,
      trip.endDate,
      tripToday(trip, now),
    );
    (timing.kind === "past" ? past : upcoming).push(trip);
  }
  upcoming.sort((a, b) => cmp(a.startDate, b.startDate));
  past.sort((a, b) => cmp(b.endDate, a.endDate));
  return { upcoming, past };
}

interface Archivable extends Dated {
  archivedAt?: string | null;
}

/** 만든 사람이 보관한 여행인지(결정 0108). 값이 없던 때 저장한 여행 정보는 보관하지 않은 것이다 */
export function isArchived(trip: { archivedAt?: string | null }): boolean {
  return typeof trip.archivedAt === "string" && trip.archivedAt !== "";
}

/**
 * 목록의 세 묶음. 보관한 여행(결정 0108)을 먼저 빼고, 나머지를 `splitTrips`로 나눈다.
 * 보관한 여행은 최근에 보관한 순서다. 시각이 같으면 받은 순서를 지킨다.
 */
export function groupTrips<T extends Archivable>(
  trips: readonly T[],
  now: number,
): { upcoming: T[]; past: T[]; archived: T[] } {
  const archived = trips.filter(isArchived);
  const { upcoming, past } = splitTrips(
    trips.filter((trip) => !isArchived(trip)),
    now,
  );
  // 소수 자리 수가 달라도 맞게 견주도록 글이 아니라 시각으로 본다.
  const at = (trip: T) => Date.parse(trip.archivedAt ?? "") || 0;
  archived.sort((a, b) => at(b) - at(a));
  return { upcoming, past, archived };
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
