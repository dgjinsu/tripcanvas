import { dayCount, parseDate } from "./days";

// 내 여행 목록의 계산. 다가오는 여행과 지난 여행을 나누고, 카드에 쓸 글을 만든다.

const DAY_MS = 86_400_000;

/** 오늘 날짜를 `2027-01-10` 꼴로. 이 기기의 시간대로 센다 */
export function todayDate(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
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

/** `D-12`, `내일 출발`, `여행 중 · Day 2`, `지난 여행` */
export function formatTiming(timing: TripTiming): string {
  switch (timing.kind) {
    case "upcoming":
      return timing.daysLeft === 1 ? "내일 출발" : `D-${timing.daysLeft}`;
    case "ongoing":
      return `여행 중 · Day ${timing.dayNumber}`;
    case "past":
      return "지난 여행";
  }
}

/** `2박 3일`, 하루면 `당일치기` */
export function formatNightsDays(startDate: string, endDate: string): string {
  const days = dayCount(startDate, endDate);
  if (days <= 1) {
    return "당일치기";
  }
  return `${days - 1}박 ${days}일`;
}

interface Dated {
  startDate: string;
  endDate: string;
}

/**
 * 다가오는 여행(하는 중 포함)은 출발이 가까운 순서, 지난 여행은 최근에 다녀온 순서다.
 * 날짜가 같으면 받은 순서를 지킨다.
 */
export function splitTrips<T extends Dated>(
  trips: readonly T[],
  today: string,
): { upcoming: T[]; past: T[] } {
  const upcoming: T[] = [];
  const past: T[] = [];
  for (const trip of trips) {
    const timing = tripTiming(trip.startDate, trip.endDate, today);
    (timing.kind === "past" ? past : upcoming).push(trip);
  }
  upcoming.sort((a, b) => cmp(a.startDate, b.startDate));
  past.sort((a, b) => cmp(b.endDate, a.endDate));
  return { upcoming, past };
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
