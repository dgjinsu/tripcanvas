import type { Lodging } from "../collab/lodging";
import { nightCountOf } from "../collab/lodging";
import type { Route } from "../collab/route";
import { dayCount } from "../trip/days";

// 여행 기간 고치기(결정 0033)의 안내. Day 번호는 그대로 두고 날짜만 바뀐다.
// 줄인 기간 밖의 동선과 숙소는 문서에서 지우지 않는다. 기간 밖이라 읽지 않을 뿐이고 다시 늘리면 돌아온다.

export interface PeriodImpact {
  /** 새 기간 밖으로 나가는 Day 중 장소가 있는 Day 번호 */
  days: number[];
  /** 그 Day들의 장소 수 */
  stops: number;
  /** 새 기간 밖으로 나가는 밤 중 숙소를 확정한 밤 번호 */
  nights: number[];
}

/** 새 기간이 지금 동선과 숙소 확정에서 무엇을 숨기는가. 날짜가 틀렸으면 null이다 */
export function periodImpact(
  route: Route,
  lodging: Lodging,
  startDate: string,
  endDate: string,
): PeriodImpact | null {
  const days = dayCount(startDate, endDate);
  if (days <= 0) {
    return null;
  }
  const nights = nightCountOf(days);
  const hiddenDays = [...route.days]
    .filter(([day, stops]) => day > days && stops.length > 0)
    .map(([day]) => day)
    .sort((a, b) => a - b);
  return {
    days: hiddenDays,
    stops: hiddenDays.reduce(
      (sum, day) => sum + (route.days.get(day)?.length ?? 0),
      0,
    ),
    nights: [...lodging.nights.keys()].filter((n) => n > nights),
  };
}

/** 안내 문구. 숨기는 것이 없으면 빈 배열이다 */
export function describeImpact(impact: PeriodImpact): string[] {
  const lines: string[] = [];
  if (impact.days.length > 0) {
    const days = impact.days.map((d) => `Day ${d}`).join(", ");
    lines.push(
      `${days}의 장소 ${impact.stops}곳이 기간 밖으로 나가요. 후보 탭의 'Day를 정하지 않은 확정 장소'에 보여요.`,
    );
  }
  if (impact.nights.length > 0) {
    const nights = impact.nights.map((n) => `${n}박째`).join(", ");
    lines.push(`${nights} 숙소 확정이 숨겨져요.`);
  }
  if (lines.length > 0) {
    lines.push("기간을 다시 늘리면 돌아와요.");
  }
  return lines;
}
