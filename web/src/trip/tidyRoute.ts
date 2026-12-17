// 동선 정리 제안의 규칙(결정 0066). React와 Yjs 없이 계산만 한다.
// 길찾기를 부르지 않고 직선 거리만 쓴다. 이미 받은 이동 시간도 보지 않는다. 사람마다 받은 값이 달라 제안이 달라지기 때문이다.
import type { LatLng } from "../geo/latLng";
import { shortestOrder, wholeMeters } from "../geo/visitOrder";
import { buildSchedule, type DaySchedule } from "./schedule";
import { isSamePoint, type LegTime, type TravelLeg } from "./travelTime";

/** 이만큼은 줄어야 알린다(m). 걸어서 15분쯤이다 */
export const TIDY_MIN_METERS = 1000;
/** 지금 거리의 이만큼은 줄어야 알린다. 100km를 도는 날의 1km는 바꿀 만한 차이가 아니다 */
export const TIDY_MIN_RATIO = 0.1;
/** 하루에 이보다 많으면 제안하지 않는다 */
export const TIDY_MAX_STOPS = 200;

// 방문 시각에 늦는지 두 순서를 견줄 때만 쓰는 값. 화면에 시각으로 보여 주지 않는다.
/** 시내 대중교통이 직선 거리로 한 시간에 가는 거리(m) */
const ASSUMED_METERS_PER_HOUR = 15_000;
const ASSUMED_STAY_MINUTES = 60;
const ASSUMED_START = 9 * 60;

export interface TidyStop {
  /** 위치를 모르면 null이다 */
  position: LatLng | null;
  /** 방문 시각(자정부터 센 분) */
  arriveAt: number | null;
  /** 머무는 시간(분) */
  stay: number | null;
}

/** 시작이나 끝 숙소. 정하지 않았으면 null이다 */
export type TidyEnd = { position: LatLng | null } | null;

export interface TidyInput {
  /** 지금 순서대로 */
  stops: readonly TidyStop[];
  start: TidyEnd;
  end: TidyEnd;
  /** Day의 시작 시각(분) */
  startAt: number | null;
  /** 여행의 마지막 Day인지 */
  lastDay: boolean;
}

export interface TidyOrder {
  /** 제안 순서. 값은 `stops`의 자리다 */
  order: number[];
  /** 지금과 바꾼 뒤의 직선 거리(m) */
  before: number;
  after: number;
}

/**
 * 덜 돌아가는 순서. 눈에 띄게 줄지 않거나 방문 시각을 지킬 수 없으면 null이다.
 *
 * - 위치를 모르는 곳은 제자리에 둔다. 거리도 빼고 센다.
 * - 시작 숙소의 자리를 모르면 첫 장소를 그대로 둔다. 마지막 Day이거나 끝 숙소의 자리를 모르면 마지막 장소도 그대로 둔다.
 * - 방문 시각이 있는 곳끼리는 시각 순서를 지킨다.
 * - 먼저 마음껏 옮겨 보고, 방문 시각에 더 늦어지면 시각이 있는 곳을 제자리에 두고 다시 찾는다.
 */
export function tidyOrder(input: TidyInput): TidyOrder | null {
  const { stops } = input;
  const start = input.start?.position ?? null;
  const end = input.end?.position ?? null;
  const known = stops.flatMap(({ position }, stop) =>
    position ? [{ stop, position }] : [],
  );
  if (known.length < 2 || stops.length > TIDY_MAX_STOPS) {
    return null;
  }
  const points = known.map(({ position }) => position);
  const before = pathMeters([start, ...points, end]);
  const enough = Math.max(TIDY_MIN_METERS, before * TIDY_MIN_RATIO);
  if (before < enough) {
    return null;
  }
  const now = estimate(input, null);
  const clocks = now.stops.map(({ fixed }) => fixed);
  const ranks = clockRanks(clocks);
  const timed = clocks.some((clock) => clock !== null);
  const keepLast = end === null && (input.end !== null || input.lastDay);

  for (const holdTimed of timed ? [false, true] : [false]) {
    const found = shortestOrder({
      points,
      start,
      end,
      pinned: known.map(
        ({ stop }, at) =>
          (at === 0 && start === null) ||
          (at === known.length - 1 && keepLast) ||
          (holdTimed && clocks[stop] !== null),
      ),
      ranks: known.map(({ stop }) => ranks[stop]!),
    });
    if (found === null || before - found.meters < enough) {
      // 제자리에 두는 곳이 늘면 더 줄지 않는다.
      return null;
    }
    // 위치를 모르는 곳은 제자리에 두고 나머지 자리를 채운다.
    const moved = found.order.map((at) => known[at]!.stop);
    let next = 0;
    const order = stops.map(({ position }, stop) =>
      position ? moved[next++]! : stop,
    );
    if (!timed || keepsTimes(now, estimate(input, order), order)) {
      return { order, before, after: found.meters };
    }
  }
  return null;
}

function pathMeters(positions: readonly (LatLng | null)[]): number {
  const known = positions.filter((position) => position !== null);
  return known.reduce(
    (total, position, i) => total + wholeMeters(known[i - 1] ?? null, position),
    0,
  );
}

/** 방문 시각이 이른 것부터의 차례. 시각이 같으면 지금 순서다 */
function clockRanks(clocks: readonly (number | null)[]): (number | null)[] {
  const sorted = clocks
    .flatMap((clock, stop) => (clock === null ? [] : [{ clock, stop }]))
    .sort((a, b) => a.clock - b.clock || a.stop - b.stop);
  const ranks = clocks.map((): number | null => null);
  sorted.forEach(({ stop }, rank) => {
    ranks[stop] = rank;
  });
  return ranks;
}

/**
 * 두 순서를 견줄 어림 시간표. 이동은 직선 거리로, 안 적은 시간은 정해 둔 값으로 채운다.
 * 모르는 시간을 0으로 두면 장소를 약속 앞에 몰아넣어도 늦지 않는 것처럼 보인다.
 */
function estimate(
  { stops, start, end, startAt }: TidyInput,
  order: readonly number[] | null,
): DaySchedule {
  const day = order ? order.map((stop) => stops[stop]!) : stops;
  let from = start?.position ?? null;
  const legTo = (to: LatLng | null): TravelLeg | null => {
    const leg = from && to ? { from, to } : null;
    from = to ?? from;
    return leg;
  };
  return buildSchedule(
    {
      start: startAt ?? ASSUMED_START,
      fromLodging: start !== null,
      fixed: day.map(({ arriveAt }) => arriveAt),
      stays: day.map(({ stay }) => stay ?? ASSUMED_STAY_MINUTES),
      legs: day.map(({ position }) => legTo(position)),
      toLodging: end !== null,
      endLeg: legTo(end?.position ?? null),
    },
    assumedTime,
  );
}

function assumedTime(leg: TravelLeg): LegTime {
  return isSamePoint(leg)
    ? { kind: "same" }
    : {
        kind: "ok",
        seconds:
          (wholeMeters(leg.from, leg.to) / ASSUMED_METERS_PER_HOUR) * 3600,
      };
}

/** 바꿔도 방문 시각의 순서를 지키고, 어느 곳도 더 늦지 않고, 하루가 더 늦게 끝나지 않는지 */
function keepsTimes(
  now: DaySchedule,
  next: DaySchedule,
  order: readonly number[],
): boolean {
  let last = -Infinity;
  const kept = next.stops.every(({ fixed, late }, at) => {
    const before = now.stops[order[at]!]!;
    if (fixed === null) {
      return true;
    }
    // 새벽 시각이 다른 날로 넘어가면 같은 약속이 아니다.
    const ok =
      fixed === before.fixed &&
      fixed >= last &&
      (late?.minutes ?? 0) <= (before.late?.minutes ?? 0);
    last = fixed;
    return ok;
  });
  return kept && (next.end?.at ?? 0) <= (now.end?.at ?? 0);
}
