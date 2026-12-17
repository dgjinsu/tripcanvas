// 여러 곳을 가장 짧게 도는 순서를 찾는다(결정 0066). 직선 거리만 본다.
// React, 카카오, Yjs를 가져오지 않는다. 무작위와 시계를 쓰지 않아서 같은 입력이면 어느 화면에서나 같은 순서가 나온다.
import { distanceMeters } from "./distance";
import type { LatLng } from "./latLng";

/** 여기까지는 모든 순서를 견줘 가장 짧은 것을 찾는다. 그 위는 지금 순서를 조금씩 고쳐 어림한다 */
export const EXACT_STOPS = 12;
/** 어림할 때 견주는 횟수의 상한. 시간으로 끊으면 느린 화면에서 다른 순서가 나온다 */
const SEARCH_BUDGET = 1_000_000;
/** 어림할 때 한 번에 옮기는 곳의 수 */
const MOVE_LENGTH = 3;

export interface OrderProblem {
  /** 지금 순서대로의 자리 */
  points: readonly LatLng[];
  /** 움직이지 않는 양 끝. 없으면 null이다 */
  start: LatLng | null;
  end: LatLng | null;
  /** 제자리에 둘 곳. `points`와 같은 차례다 */
  pinned: readonly boolean[];
  /** 서로의 앞뒤를 지킬 곳의 차례. 작은 수가 먼저다. 지킬 것이 없으면 null이다. 같은 수를 두 번 쓰지 않는다 */
  ranks: readonly (number | null)[];
}

export interface VisitOrder {
  /** 새 순서. 값은 `points`의 자리다 */
  order: number[];
  /** 양 끝까지 더한 거리(m) */
  meters: number;
}

/** 구간마다 1m로 반올림한 거리. 브라우저마다 다른 소수 끝자리가 순서를 바꾸지 않게 한다 */
export function wholeMeters(a: LatLng | null, b: LatLng | null): number {
  return a && b ? Math.round(distanceMeters(a, b)) : 0;
}

/** 가장 짧은 순서. 같은 길이면 지금 순서에 가까운 쪽이다. 조건을 지킬 순서가 없으면 null이다 */
export function shortestOrder(problem: OrderProblem): VisitOrder | null {
  const { points, start, end } = problem;
  const count = points.length;
  if (count === 0) {
    return { order: [], meters: wholeMeters(start, end) };
  }
  // 끝 두 줄은 양 끝이다. 없는 끝까지는 0m로 센다.
  const nodes = [...points, start, end];
  const meters = nodes.map((a) => nodes.map((b) => wholeMeters(a, b)));
  return count <= EXACT_STOPS
    ? exactOrder(problem, meters)
    : improvedOrder(problem, meters);
}

/**
 * 들른 곳의 묶음과 마지막 곳마다 남은 길의 최솟값을 구한다(Held-Karp).
 * 12곳이면 2^12 × 12 × 12번쯤이라 몇 밀리초에 끝난다.
 */
function exactOrder(
  { pinned, ranks }: OrderProblem,
  meters: readonly (readonly number[])[],
): VisitOrder | null {
  const count = pinned.length;
  const startNode = count;
  const endNode = count + 1;
  const full = (1 << count) - 1;
  // 먼저 들러야 하는 곳들
  const needs = ranks.map((rank) =>
    ranks.reduce<number>(
      (bits, other, i) =>
        rank !== null && other !== null && other < rank
          ? bits | (1 << i)
          : bits,
      0,
    ),
  );
  const allowed = (visited: number, at: number, next: number) =>
    (visited & (1 << next)) === 0 &&
    (visited & needs[next]!) === needs[next] &&
    (pinned[at] ? next === at : !pinned[next]);

  const rest = new Float64Array((full + 1) * count).fill(Infinity);
  const best = (visited: number, at: number, from: number) => {
    let found = { next: -1, meters: Infinity };
    for (let next = 0; next < count; next++) {
      if (allowed(visited, at, next)) {
        const total =
          meters[from]![next]! + rest[(visited | (1 << next)) * count + next]!;
        // 같으면 먼저 나온 것, 곧 지금 앞에 있는 곳을 고른다.
        if (total < found.meters) {
          found = { next, meters: total };
        }
      }
    }
    return found;
  };
  for (let last = 0; last < count; last++) {
    rest[full * count + last] = meters[last]![endNode]!;
  }
  for (let visited = full - 1; visited > 0; visited--) {
    const at = bitCount(visited);
    for (let last = 0; last < count; last++) {
      if (visited & (1 << last)) {
        rest[visited * count + last] = best(visited, at, last).meters;
      }
    }
  }
  const order: number[] = [];
  let visited = 0;
  let from = startNode;
  const total = best(0, 0, startNode).meters;
  if (total === Infinity) {
    return null;
  }
  for (let at = 0; at < count; at++) {
    const { next } = best(visited, at, from);
    order.push(next);
    visited |= 1 << next;
    from = next;
  }
  return { order, meters: total };
}

function bitCount(bits: number): number {
  let count = 0;
  for (let rest = bits; rest > 0; rest &= rest - 1) {
    count += 1;
  }
  return count;
}

/**
 * 지금 순서에서 시작해 구간 뒤집기, 몇 곳 옮기기, 두 곳 맞바꾸기로 짧아지는 동안 고친다.
 * 가장 짧은 순서가 아닐 수 있지만 지금보다 길어지지 않는다.
 */
function improvedOrder(
  problem: OrderProblem,
  meters: readonly (readonly number[])[],
): VisitOrder | null {
  const count = problem.points.length;
  const first = rankedStart(problem);
  if (!isAllowed(first, problem)) {
    return null;
  }
  let path = [count, ...first, count + 1];
  const d = (a: number, b: number) => meters[path[a]!]![path[b]!]!;
  let budget = SEARCH_BUDGET;

  /** 짧아지고 조건을 지키면 바꾼다 */
  const accept = (change: number, build: () => number[]): boolean => {
    budget -= 1;
    if (change >= 0) {
      return false;
    }
    budget -= count;
    const next = build();
    if (!isAllowed(next.slice(1, -1), problem)) {
      return false;
    }
    path = next;
    return true;
  };

  const sweep = (): boolean => {
    let improved = false;
    for (let i = 1; i <= count && budget > 0; i++) {
      for (let j = i + 1; j <= count && budget > 0; j++) {
        const reversed = d(i - 1, j) + d(i, j + 1) - d(i - 1, i) - d(j, j + 1);
        improved =
          accept(reversed, () => [
            ...path.slice(0, i),
            ...path.slice(i, j + 1).reverse(),
            ...path.slice(j + 1),
          ]) || improved;
        if (j > i + 1) {
          const swapped =
            d(i - 1, j) +
            d(j, i + 1) +
            d(j - 1, i) +
            d(i, j + 1) -
            (d(i - 1, i) + d(i, i + 1) + d(j - 1, j) + d(j, j + 1));
          improved =
            accept(swapped, () => {
              const next = [...path];
              next[i] = path[j]!;
              next[j] = path[i]!;
              return next;
            }) || improved;
        }
      }
      for (let length = 1; length <= MOVE_LENGTH; length++) {
        const j = i + length - 1;
        if (j > count) {
          break;
        }
        // i~j를 떼어 to와 to+1 사이에 넣는다.
        for (let to = 0; to <= count && budget > 0; to++) {
          if (to >= i - 1 && to <= j) {
            continue;
          }
          const moved =
            d(i - 1, j + 1) +
            d(to, i) +
            d(j, to + 1) -
            (d(i - 1, i) + d(j, j + 1) + d(to, to + 1));
          improved =
            accept(moved, () => {
              const piece = path.slice(i, j + 1);
              const left = path.slice(0, i);
              const right = path.slice(j + 1);
              return to < i
                ? [
                    ...left.slice(0, to + 1),
                    ...piece,
                    ...left.slice(to + 1),
                    ...right,
                  ]
                : [
                    ...left,
                    ...right.slice(0, to - j),
                    ...piece,
                    ...right.slice(to - j),
                  ];
            }) || improved;
        }
      }
    }
    return improved;
  };
  while (budget > 0 && sweep());

  let total = 0;
  for (let at = 1; at < path.length; at++) {
    total += d(at - 1, at);
  }
  return { order: path.slice(1, -1), meters: total };
}

/** 지금 순서에서 앞뒤를 지킬 곳만 그 자리들 안에서 차례대로 놓는다 */
function rankedStart({ ranks, pinned }: OrderProblem): number[] {
  const ranked = ranks
    .flatMap((rank, i) => (rank !== null && !pinned[i] ? [{ rank, i }] : []))
    .sort((a, b) => a.rank - b.rank);
  let at = 0;
  return ranks.map((rank, i) =>
    rank !== null && !pinned[i] ? ranked[at++]!.i : i,
  );
}

function isAllowed(
  order: readonly number[],
  { pinned, ranks }: OrderProblem,
): boolean {
  let last = -Infinity;
  return order.every((stop, at) => {
    const rank = ranks[stop] ?? null;
    if ((pinned[at] && stop !== at) || (rank !== null && rank < last)) {
      return false;
    }
    last = rank ?? last;
    return true;
  });
}
