import { generateNKeysBetween } from "fractional-indexing";
import type * as Y from "yjs";
import { dayLodging, readLodging, type Lodging } from "./lodging";
import type { Pin } from "./pins";
import { readRoute, visibleStops, type Route, type StopValue } from "./route";
import { readDayStarts } from "./schedule";
import { readTripPins } from "./slots";
import { tripMaps, type WriteOrigin } from "./tripDoc";

// 동선 정리 제안을 문서에 쓴다(결정 0066).
//
// - 제안은 문서에 쓰지 않는다. 화면마다 계산한다. 사람이 눌렀을 때만 순서 키를 쓴다(원칙 7).
// - 누르는 순간의 문서가 제안을 만들 때와 다르면 쓰지 않는다.
// - 순서가 그대로인 항목의 키는 건드리지 않는다. 남이 동시에 옮긴 항목과 덜 부딪힌다.

/** 제안을 만들 때 문서에서 읽는 것 */
export interface DayFacts {
  day: number;
  /** 여행 기간의 Day 수 */
  dayCount: number;
  /** `readTripPins`로 읽은 핀 */
  pins: readonly Pin[];
  route: Route;
  lodging: Lodging;
  dayStarts: ReadonlyMap<number, number>;
}

/**
 * 제안의 근거를 한 줄로 적은 것. 이 값이 같으면 같은 제안이 나온다.
 * 이름, 메모, 표, 댓글처럼 순서와 상관없는 것은 넣지 않는다. 그런 것을 고쳤다고 제안을 버리지 않는다.
 * 카카오 장소의 자리는 문서에 없으므로 장소 id를 넣는다(결정 0007).
 */
export function dayBasis({
  day,
  dayCount,
  pins,
  route,
  lodging,
  dayStarts,
}: DayFacts): string {
  const byId = new Map(pins.map((pin) => [pin.id, pin]));
  const place = (id: string | null) => {
    const pin = id === null ? undefined : byId.get(id);
    if (!pin) {
      return null;
    }
    return pin.kind === "kakao"
      ? pin.kakao.placeId
      : pin.position && [pin.position.lat, pin.position.lng];
  };
  const { start, end } = dayLodging(lodging, day);
  return JSON.stringify([
    day,
    dayCount,
    dayStarts.get(day) ?? null,
    start,
    place(start),
    end,
    place(end),
    (route.days.get(day) ?? []).map((id) => [
      id,
      place(id),
      byId.get(id)?.arriveAt ?? null,
      byId.get(id)?.stayMinutes ?? null,
    ]),
  ]);
}

/** 지금 문서의 근거 */
export function readDayBasis(
  doc: Y.Doc,
  day: number,
  dayCount: number,
): string {
  return dayBasis({
    day,
    dayCount,
    pins: readTripPins(doc),
    route: readRoute(doc, dayCount),
    lodging: readLodging(doc, dayCount),
    dayStarts: readDayStarts(doc, dayCount),
  });
}

/**
 * 순서대로 커지는 가장 긴 줄기의 자리들. 이 자리의 항목은 그대로 두고 나머지만 옮기면 된다.
 * 길이가 같은 줄기가 여럿이어도 늘 같은 것을 고른다.
 */
export function risingRun<T extends string | number>(
  values: readonly T[],
): number[] {
  /** 각 자리에서 끝나는 가장 긴 줄기의 길이와 앞자리 */
  const runs: { length: number; from: number }[] = [];
  let best = -1;
  values.forEach((value, at) => {
    const run = { length: 1, from: -1 };
    for (let i = 0; i < at; i++) {
      if (values[i]! < value && runs[i]!.length >= run.length) {
        run.length = runs[i]!.length + 1;
        run.from = i;
      }
    }
    runs.push(run);
    if (best < 0 || run.length > runs[best]!.length) {
      best = at;
    }
  });
  const kept: number[] = [];
  for (let at = best; at >= 0; at = runs[at]!.from) {
    kept.unshift(at);
  }
  return kept;
}

/**
 * 한 Day의 순서를 `next`로 바꾼다. 한 트랜잭션에서 써서 되돌리기 한 번에 모두 돌아온다.
 * `basis`는 제안을 만들 때의 `dayBasis`다. 지금 문서와 다르면 쓰지 않고 false다.
 * 두 사람이 같은 제안을 동시에 눌러도 같은 키를 같은 값으로 쓰므로 순서가 섞이지 않는다.
 */
export function reorderDay(
  doc: Y.Doc,
  {
    day,
    dayCount,
    basis,
    next,
  }: { day: number; dayCount: number; basis: string; next: readonly string[] },
  origin: WriteOrigin,
): boolean {
  if (readDayBasis(doc, day, dayCount) !== basis) {
    return false;
  }
  const orders = new Map(
    visibleStops(doc, day, "").map(({ pinId, order }) => [pinId, order]),
  );
  if (
    next.length !== orders.size ||
    new Set(next).size !== next.length ||
    !next.every((id) => orders.has(id))
  ) {
    throw new RangeError("next: 그 Day의 장소를 한 번씩 담아야 한다");
  }
  // 키가 같은 항목은 하나만 남는다. 나머지는 새 키를 받아 그 사이에도 넣을 수 있게 된다.
  const keys = next.map((id) => orders.get(id)!);
  const kept = [...risingRun(keys), next.length];
  const { stops } = tripMaps(doc);
  doc.transact(() => {
    let from = 0;
    for (const to of kept) {
      const fresh = generateNKeysBetween(
        keys[from - 1] ?? null,
        keys[to] ?? null,
        to - from,
      );
      fresh.forEach((order, i) => {
        stops.set(next[from + i]!, { day, order } satisfies StopValue);
      });
      from = to + 1;
    }
  }, origin);
  return true;
}
