// 동선 정리 제안(결정 0066)을 여행 문서와 화면이 찾은 위치에 잇는다. React 없이 계산만 한다.
import { dayBasis, risingRun, type DayFacts } from "../collab/tidy";
import type { LatLng } from "../geo/latLng";
import type { LineView } from "../map/mapLines";
import { dayColor } from "../trip/dayColors";
import { tidyOrder } from "../trip/tidyRoute";
import { pinLocated, pinPosition, type PlaceLookup } from "./pinViews";
import { dayPlan, planLegs, planSequence } from "./routeViews";

/** 한 Day의 제안. 만들 때의 문서에만 맞는다 */
export interface TidyPlan {
  day: number;
  dayCount: number;
  /** 제안의 근거. 쓸 때 지금 문서와 견준다 */
  basis: string;
  /** 지금 순서와 제안 순서의 핀 id */
  before: string[];
  next: string[];
  /** 순서를 옮기는 핀 id. 나머지는 서로의 앞뒤가 그대로다 */
  moved: ReadonlySet<string>;
  beforeMeters: number;
  afterMeters: number;
  /** 위치를 몰라 제자리에 둔 곳의 수 */
  unknown: number;
  /** 제안 순서를 잇는 길. 지도에 흐리게 그린다 */
  path: LatLng[];
  /** 같은 제안인지 견줄 값 */
  key: string;
}

/** 눈에 띄게 줄지 않으면 null이다. 위치를 아직 찾는 중이어도 null이다. 찾을 때마다 제안이 바뀌지 않게 한다 */
export function tidyPlan(
  facts: DayFacts,
  places: ReadonlyMap<string, PlaceLookup>,
): TidyPlan | null {
  const { day, dayCount, pins, route, lodging, dayStarts } = facts;
  const plan = dayPlan(route, lodging, day);
  const byId = new Map(pins.map((pin) => [pin.id, pin]));
  const positionOf = (id: string) => {
    const pin = byId.get(id);
    return pin ? pinPosition(pin, places) : null;
  };
  if (
    planSequence(plan).some((id) => {
      const pin = byId.get(id);
      return pin !== undefined && pinLocated(pin, places) === "loading";
    })
  ) {
    return null;
  }
  const end = (id: string | null) =>
    id === null ? null : { position: positionOf(id) };
  const stops = plan.stops.map((id) => ({
    position: positionOf(id),
    arriveAt: byId.get(id)?.arriveAt ?? null,
    stay: byId.get(id)?.stayMinutes ?? null,
  }));
  const found = tidyOrder({
    stops,
    start: end(plan.start),
    end: end(plan.end),
    startAt: dayStarts.get(day) ?? null,
    lastDay: day === dayCount,
  });
  if (found === null) {
    return null;
  }
  const before = [...plan.stops];
  const next = found.order.map((at) => before[at]!);
  const kept = new Set(risingRun(found.order).map((at) => next[at]!));
  const basis = dayBasis(facts);
  const nextPlan = { ...plan, stops: next };
  const path = planSequence(nextPlan)
    .map(positionOf)
    .filter((position) => position !== null);
  return {
    day,
    dayCount,
    basis,
    before,
    next,
    moved: new Set(next.filter((id) => !kept.has(id))),
    // 동선 아래의 '직선 거리 합'과 같은 값이 나오게 같은 함수로 센다.
    beforeMeters: planLegs(plan, pins, places).total,
    afterMeters: planLegs(nextPlan, pins, places).total,
    unknown: stops.filter(({ position }) => position === null).length,
    path,
    // 찾은 위치가 달라져도 다른 제안이다.
    key: JSON.stringify([basis, next, path]),
  };
}

/** 줄어드는 거리. 화면에 적는 두 거리를 눈으로 뺀 값과 같게 한다 */
export function savedKm({
  beforeMeters,
  afterMeters,
}: Pick<TidyPlan, "beforeMeters" | "afterMeters">): string {
  const shown = (meters: number) => Number((meters / 1000).toFixed(1));
  return `${(shown(beforeMeters) - shown(afterMeters)).toFixed(1)}km`;
}

/** 지도에 그릴 제안 순서. 지금 선을 가리지 않게 넓고 흐리게 깐다 */
export function tidyLine(day: number, path: readonly LatLng[]): LineView {
  return {
    id: "tidy",
    path: [...path],
    style: { color: dayColor(day), width: 12, opacity: 0.3 },
  };
}
