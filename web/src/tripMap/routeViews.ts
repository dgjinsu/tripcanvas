// 동선 연결선과 구간 거리를 만든다. React와 지도 없이 계산만 한다.
// 위치를 모르는 핀은 건너뛴다. 카카오 핀의 위치는 화면 메모리에서 찾은 값만 쓴다(docs/realtime.md).
import { dayLodging, type Lodging } from "../collab/lodging";
import type { Pin } from "../collab/pins";
import type { Route } from "../collab/route";
import { routeLegs, type RouteLegs } from "../geo/distance";
import type { LatLng } from "../geo/latLng";
import type { LineStyle } from "../map/mapView";
import type { LineView } from "../map/mapLines";
import type { RemoteDrag } from "../presence/awareness";
import { dayColor } from "../trip/dayColors";
import type { TravelLeg } from "../trip/travelTime";
import { pinPosition, type PlaceLookup } from "./pinViews";

/** 고른 Day의 선. 다른 Day의 선은 그리지 않는다(design-rules.md의 '핀') */
const FOCUSED: Omit<LineStyle, "color"> = { width: 4, opacity: 1 };
/** Day를 고르지 않았을 때(전체와 후보 탭) */
const PLAIN: Omit<LineStyle, "color"> = { width: 3, opacity: 0.8 };

/** 연결선과 거리에 쓰는 위치. 남이 끄는 직접 핀은 핀처럼 끄는 위치를 쓴다 */
function positionsOf(
  ids: readonly string[],
  pins: readonly Pin[],
  places: ReadonlyMap<string, PlaceLookup>,
  drags: ReadonlyMap<string, RemoteDrag> = new Map(),
): (LatLng | null)[] {
  const byId = new Map(pins.map((pin) => [pin.id, pin]));
  return ids.map((id) => {
    const pin = byId.get(id);
    if (!pin) {
      return null;
    }
    const drag = pin.kind === "dropped" ? drags.get(pin.id) : undefined;
    return drag?.position ?? pinPosition(pin, places);
  });
}

/** 한 Day의 동선. 시작과 끝 숙소는 `lodging`에서 계산한다(Day N의 시작은 N-1박째, 끝은 N박째) */
export interface DayPlan {
  start: string | null;
  stops: readonly string[];
  end: string | null;
}

export function dayPlan(
  route: Route,
  lodging: Lodging | null,
  day: number,
): DayPlan {
  const { start, end } = lodging
    ? dayLodging(lodging, day)
    : { start: null, end: null };
  return { start, stops: route.days.get(day) ?? [], end };
}

/** 끝 숙소를 선과 거리에 넣는지. 시작과 같은 숙소이고 사이에 장소가 없으면 같은 자리라 넣지 않는다 */
export function endCounts(plan: DayPlan): boolean {
  return (
    plan.end !== null && !(plan.stops.length === 0 && plan.end === plan.start)
  );
}

/** 선과 거리에 쓰는 핀 순서. 시작 숙소, 장소들, 끝 숙소다 */
export function planSequence(plan: DayPlan): string[] {
  return [
    ...(plan.start !== null ? [plan.start] : []),
    ...plan.stops,
    ...(endCounts(plan) ? [plan.end!] : []),
  ];
}

/** 동선이 있거나 숙소가 시작이나 끝인 Day들. 작은 번호부터다 */
function plannedDays(route: Route, lodging: Lodging | null): number[] {
  const days = new Set(route.days.keys());
  for (const night of lodging?.nights.keys() ?? []) {
    days.add(night);
    days.add(night + 1);
  }
  return [...days].sort((a, b) => a - b);
}

/**
 * Day마다 순서대로 핀을 잇는 선. 위치를 모르는 핀은 건너뛰고 앞뒤를 잇는다.
 * 숙소가 정해진 밤이면 그 숙소에서 시작하고 그 숙소에서 끝난다.
 * `focusDay`가 있으면 그 Day의 선만 진하게 그린다(결정 0071).
 */
export function buildRouteLines({
  route,
  lodging = null,
  pins,
  places,
  drags,
  focusDay,
}: {
  route: Route;
  lodging?: Lodging | null;
  pins: readonly Pin[];
  places: ReadonlyMap<string, PlaceLookup>;
  drags?: ReadonlyMap<string, RemoteDrag>;
  focusDay: number | null;
}): LineView[] {
  const lines: LineView[] = [];
  for (const day of plannedDays(route, lodging)) {
    if (focusDay !== null && focusDay !== day) {
      continue;
    }
    const ids = planSequence(dayPlan(route, lodging, day));
    const path = positionsOf(ids, pins, places, drags).filter(
      (p): p is LatLng => p !== null,
    );
    if (path.length < 2) {
      continue;
    }
    lines.push({
      id: `day-${day}`,
      path,
      style: {
        color: dayColor(day),
        ...(focusDay === null ? PLAIN : FOCUSED),
      },
    });
  }
  return lines;
}

/** 그 Day의 장소와 시작·끝 숙소의 자리. 지도를 그 Day에 맞출 때 쓴다. 위치를 모르는 핀은 뺀다 */
export function dayPositions(
  route: Route,
  lodging: Lodging | null,
  day: number,
  pins: readonly Pin[],
  places: ReadonlyMap<string, PlaceLookup>,
): LatLng[] {
  return positionsOf(
    planSequence(dayPlan(route, lodging, day)),
    pins,
    places,
  ).filter((p): p is LatLng => p !== null);
}

/** 한 Day의 구간 거리와 합. 줄 순서는 `ids`를 따른다 */
export function dayLegs(
  ids: readonly string[],
  pins: readonly Pin[],
  places: ReadonlyMap<string, PlaceLookup>,
): RouteLegs {
  return routeLegs(positionsOf(ids, pins, places));
}

/** 숙소를 넣은 한 Day의 구간 거리 */
export interface PlanLegs {
  /** 장소마다 앞(시작 숙소나 앞 장소)에서 온 거리(m). `RouteLegs.legs`처럼 줄 순서를 따른다 */
  legs: (number | null)[];
  /** 마지막 장소에서 끝 숙소까지(m). 끝 숙소가 없거나 위치를 모르면 null이다 */
  end: number | null;
  /** 시작 숙소부터 끝 숙소까지 구간 거리의 합(m) */
  total: number;
}

/** 하루 직선 거리의 합. 아는 구간이 하나도 없으면 null이다 */
export function knownMeters({ legs, end, total }: PlanLegs): number | null {
  return end !== null || legs.some((leg) => leg !== null) ? total : null;
}

/** 시작 숙소, 장소들, 끝 숙소를 잇는 구간 거리. 위치를 모르는 핀은 건너뛰고 앞뒤를 잇는다 */
export function planLegs(
  plan: DayPlan,
  pins: readonly Pin[],
  places: ReadonlyMap<string, PlaceLookup>,
): PlanLegs {
  const sequence = planSequence(plan);
  const { legs, total } = routeLegs(positionsOf(sequence, pins, places));
  const offset = plan.start !== null ? 1 : 0;
  return {
    legs: legs.slice(offset, offset + plan.stops.length),
    end: endCounts(plan) ? (legs[legs.length - 1] ?? null) : null,
    total,
  };
}

/**
 * 동선에서 이웃한 두 자리 사이의 구간. 사람이 적은 시간(결정 0104)은 두 핀 id로 찾고,
 * 카카오 길찾기(결정 0050)는 두 자리의 좌표로 부른다.
 */
export interface PlanLeg {
  fromId: string;
  toId: string;
  /** 두 자리를 모두 알 때만 있다. 없으면 카카오에 물어보지 않는다 */
  points: TravelLeg | null;
}

/** 한 Day의 구간. 자리는 `PlanLegs`와 같다 */
export interface PlanSegments {
  /** 장소마다 앞(시작 숙소나 앞 장소)에서 오는 구간. 앞이 없으면 null이다 */
  legs: (PlanLeg | null)[];
  /** 마지막 장소에서 끝 숙소까지 */
  end: PlanLeg | null;
}

/**
 * 바로 이웃한 두 자리마다 구간이 있다. `planLegs`처럼 모르는 핀을 건너뛰어 잇지 않는다.
 * 두 자리 가운데 하나라도 위치를 모르면 `points`가 없다. 실제로 가는 길이 아닌 시간을 부르지 않고, 하루 한도도 쓰지 않는다.
 * 사람이 적은 시간은 위치를 몰라도 쓸 수 있다.
 */
export function planSegments(
  plan: DayPlan,
  pins: readonly Pin[],
  places: ReadonlyMap<string, PlaceLookup>,
): PlanSegments {
  const ids = planSequence(plan);
  const positions = positionsOf(ids, pins, places);
  const segments = ids.map((toId, index): PlanLeg | null => {
    const fromId = ids[index - 1];
    if (fromId === undefined) {
      return null;
    }
    const from = positions[index - 1];
    const to = positions[index];
    return { fromId, toId, points: from && to ? { from, to } : null };
  });
  const offset = plan.start !== null ? 1 : 0;
  return {
    legs: segments.slice(offset, offset + plan.stops.length),
    end: endCounts(plan) ? (segments[segments.length - 1] ?? null) : null,
  };
}
