import { describe, expect, it } from "vitest";
import type { LatLng } from "./latLng";
import {
  EXACT_STOPS,
  shortestOrder,
  wholeMeters,
  type OrderProblem,
} from "./visitOrder";

/** 남북으로 한 줄에 선 자리. 1이 약 1.1km다 */
const at = (n: number): LatLng => ({ lat: 35 + n / 100, lng: 129 });

function problem(
  points: LatLng[],
  rest: Partial<OrderProblem> = {},
): OrderProblem {
  return {
    points,
    start: null,
    end: null,
    pinned: points.map(() => false),
    ranks: points.map(() => null),
    ...rest,
  };
}

/** 씨앗이 같으면 늘 같은 수를 내는 난수 */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

const scatter = (count: number, seed: number) => {
  const random = randomFrom(seed);
  return Array.from({ length: count }, () => ({
    lat: 35 + random() / 5,
    lng: 129 + random() / 5,
  }));
};

function lengthOf(
  order: readonly number[],
  { points, start, end }: OrderProblem,
) {
  const path = [start, ...order.map((i) => points[i]!), end];
  return path.reduce(
    (total, point, i) => total + wholeMeters(path[i - 1] ?? null, point),
    0,
  );
}

function permutations(items: number[]): number[][] {
  return items.length <= 1
    ? [items]
    : items.flatMap((item) =>
        permutations(items.filter((other) => other !== item)).map((rest) => [
          item,
          ...rest,
        ]),
      );
}

const keeps = (order: readonly number[], { pinned, ranks }: OrderProblem) => {
  const ranked = order.map((i) => ranks[i] ?? null).filter((r) => r !== null);
  return (
    order.every((stop, i) => !pinned[i] || stop === i) &&
    ranked.every((rank, i) => i === 0 || ranked[i - 1]! < rank)
  );
};

describe("shortestOrder", () => {
  it("양 끝 사이를 왔다 갔다 하지 않는 순서를 찾는다", () => {
    const found = shortestOrder(
      problem([at(3), at(1), at(4), at(2)], { start: at(0), end: at(5) }),
    );
    expect(found?.order).toEqual([1, 3, 0, 2]);
    expect(found?.meters).toBe(
      lengthOf([1, 3, 0, 2], {
        ...problem([at(3), at(1), at(4), at(2)]),
        start: at(0),
        end: at(5),
      }),
    );
  });

  it("조건을 지키는 모든 순서를 견준 것과 길이가 같다", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const random = randomFrom(seed * 97);
      const points = scatter(6, seed);
      const ranked = points.map(() => random() < 0.4);
      const ranks = ranked.map((on, i) => (on ? i : null));
      const p = problem(points, {
        start: seed % 2 ? at(0) : null,
        end: seed % 3 ? at(9) : null,
        pinned: points.map(() => random() < 0.2),
        ranks,
      });
      const best = Math.min(
        ...permutations([0, 1, 2, 3, 4, 5])
          .filter((order) => keeps(order, p))
          .map((order) => lengthOf(order, p)),
      );
      const found = shortestOrder(p)!;
      expect(keeps(found.order, p)).toBe(true);
      expect(found.meters).toBe(best);
      expect(lengthOf(found.order, p)).toBe(best);
    }
  });

  it("길이가 같으면 지금 순서를 지킨다", () => {
    const same = [at(1), at(1), at(1)];
    expect(shortestOrder(problem(same))?.order).toEqual([0, 1, 2]);
    expect(
      shortestOrder(problem([at(0), at(1), at(2)], { end: null }))?.order,
    ).toEqual([0, 1, 2]);
  });

  it("앞뒤를 지킬 곳이 제자리에 둘 곳과 부딪히면 null이다", () => {
    for (const count of [3, EXACT_STOPS + 2]) {
      const points = scatter(count, 5);
      expect(
        shortestOrder(
          problem(points, {
            pinned: points.map((_, i) => i < 2),
            ranks: points.map((_, i) => (i === 0 ? 1 : i === 1 ? 0 : null)),
          }),
        ),
      ).toBeNull();
    }
  });

  it("많으면 어림한다. 지금보다 길어지지 않고 조건을 지키며 몇 번을 해도 같다", () => {
    for (const count of [EXACT_STOPS + 1, 40, 200]) {
      const points = scatter(count, count);
      const p = problem(points, {
        start: at(0),
        end: at(0),
        pinned: points.map((_, i) => i === 5),
        // 처음에는 차례가 뒤집혀 있다.
        ranks: points.map((_, i) => (i === 2 ? 1 : i === 9 ? 0 : null)),
      });
      const found = shortestOrder(p)!;
      expect([...found.order].sort((a, b) => a - b)).toEqual(
        points.map((_, i) => i),
      );
      expect(keeps(found.order, p)).toBe(true);
      expect(lengthOf(found.order, p)).toBe(found.meters);
      expect(found.meters).toBeLessThan(
        lengthOf(
          points.map((_, i) => i),
          p,
        ),
      );
      expect(shortestOrder(p)).toEqual(found);
    }
  });

  it("한 줄에 선 많은 곳은 어림해도 차례대로 놓는다", () => {
    const places = Array.from({ length: 20 }, (_, i) => at((i * 7) % 20));
    const found = shortestOrder(
      problem(places, { start: at(-1), end: at(20) }),
    )!;
    expect(found.order.map((i) => (i * 7) % 20)).toEqual(
      places.map((_, i) => i),
    );
  });
});
