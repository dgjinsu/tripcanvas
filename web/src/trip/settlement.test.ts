import { describe, expect, it } from "vitest";
import {
  balances,
  settle,
  splitCost,
  type Balance,
  type SharedCost,
} from "./settlement";

const cost = (
  amount: number,
  payer: string,
  ...sharers: string[]
): SharedCost => ({ amount, payer, sharers });

/** 받을 돈(양수)과 보낼 돈(음수)으로 적는다 */
const debts = (values: Record<string, number>): Map<string, Balance> =>
  new Map(
    Object.entries(values).map(([id, won]) => [
      id,
      won > 0 ? { paid: won, share: 0 } : { paid: 0, share: -won },
    ]),
  );

const sum = (values: Iterable<number>) =>
  [...values].reduce((total, value) => total + value, 0);

/** 정해진 씨앗으로 짓는 0 이상 max 미만의 정수 */
function randomInts(seed: number) {
  let state = seed;
  return (max: number) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) & 0x7fffffff;
    return Math.floor((state / 0x80000000) * max);
  };
}

describe("몫 나누기", () => {
  it("남는 원은 낸 사람부터, 그다음은 참여자 id 순서로 1원씩 맡는다", () => {
    expect([...splitCost(cost(10_000, "c", "a", "b", "c"))]).toEqual([
      ["c", 3_334],
      ["a", 3_333],
      ["b", 3_333],
    ]);
    expect([...splitCost(cost(11, "z", "c", "b", "a"))]).toEqual([
      ["a", 4],
      ["b", 4],
      ["c", 3],
    ]);
  });

  it("사람 수보다 적은 돈도 잃지 않는다", () => {
    expect([...splitCost(cost(1, "b", "a", "b", "c")).values()]).toEqual([
      1, 0, 0,
    ]);
  });
});

describe("정산", () => {
  it("낸 돈에서 몫을 뺀 만큼 주고받는다. 나누지 않은 낸 사람은 모두 돌려받는다", () => {
    const people = balances([
      cost(30_000, "a", "a", "b", "c"),
      cost(6_000, "d", "a", "b"),
    ]);
    expect(people.get("a")).toEqual({ paid: 30_000, share: 13_000 });
    expect(people.get("d")).toEqual({ paid: 6_000, share: 0 });
    expect(settle(people)).toEqual([
      { from: "b", to: "a", amount: 13_000 },
      { from: "c", to: "d", amount: 6_000 },
      { from: "c", to: "a", amount: 4_000 },
    ]);
  });

  it("주고받을 것이 없으면 비어 있다", () => {
    expect(settle(balances([]))).toEqual([]);
    expect(settle(balances([cost(5_000, "a", "a")]))).toEqual([]);
  });

  it("큰 것끼리만 맞추면 더 보내게 되는 경우에도 가장 적게 보낸다", () => {
    // a 6을 f 5에게 먼저 보내면 네 번이 된다. b와 f를 먼저 맞추면 세 번이다.
    expect(settle(debts({ a: -6, b: -5, d: 4, e: 2, f: 5 }))).toEqual([
      { from: "b", to: "f", amount: 5 },
      { from: "a", to: "d", amount: 4 },
      { from: "a", to: "e", amount: 2 },
    ]);
    // 합이 0인 묶음이 세 사람씩 둘이다.
    expect(
      settle(debts({ a: -8, b: -7, c: 5, d: 3, e: 4, f: 3 })),
    ).toHaveLength(4);
  });

  it("아무렇게나 적어도 몫의 합은 쓴 돈이고, 정산대로 보내면 모두 0원이 된다", () => {
    const next = randomInts(7);
    for (let round = 0; round < 200; round += 1) {
      // 12명을 넘는 여행도 본다.
      const everyone = Array.from({ length: 1 + next(16) }, (_, i) => `u${i}`);
      const costs = Array.from({ length: 1 + next(20) }, () => {
        const sharers = everyone.filter(() => next(3) > 0);
        return cost(
          1 + next(1_000_000),
          everyone[next(everyone.length)]!,
          ...(sharers.length > 0 ? sharers : [everyone[0]!]),
        );
      });
      const people = balances(costs);
      const spent = sum(costs.map((c) => c.amount));
      expect(sum([...people.values()].map((p) => p.share))).toBe(spent);
      expect(sum([...people.values()].map((p) => p.paid))).toBe(spent);

      const left = new Map(
        [...people].map(([id, { paid, share }]) => [id, paid - share]),
      );
      const owing = [...left.values()].filter((won) => won !== 0).length;
      const transfers = settle(people);
      for (const { from, to, amount } of transfers) {
        expect(amount).toBeGreaterThan(0);
        left.set(from, left.get(from)! + amount);
        left.set(to, left.get(to)! - amount);
      }
      expect([...left.values()].every((won) => won === 0)).toBe(true);
      expect(transfers.length).toBeLessThanOrEqual(Math.max(0, owing - 1));

      // 다른 화면은 줄과 사람을 다른 순서로 받을 수 있다.
      const other = [...costs]
        .reverse()
        .map((c) => ({ ...c, sharers: [...c.sharers].reverse() }));
      expect(settle(balances(other))).toEqual(transfers);
    }
  });
});

describe("보낸 돈을 뺀 정산 (결정 0100)", () => {
  const people = () =>
    balances([cost(30_000, "a", "a", "b", "c"), cost(6_000, "d", "a", "b")]);

  it("정산대로 보낸 돈은 그 줄을 지우고 낸 돈과 몫은 그대로다", () => {
    const before = people();
    expect(settle(before, [{ from: "b", to: "a", amount: 13_000 }])).toEqual([
      { from: "c", to: "d", amount: 6_000 },
      { from: "c", to: "a", amount: 4_000 },
    ]);
    expect(before.get("a")).toEqual({ paid: 30_000, share: 13_000 });
  });

  it("모두 보내면 비고, 덜 보내면 남은 돈, 더 보내면 거꾸로 돌려줄 돈이 나온다", () => {
    const all = [
      { from: "b", to: "a", amount: 13_000 },
      { from: "c", to: "d", amount: 6_000 },
      { from: "c", to: "a", amount: 4_000 },
    ];
    expect(settle(people(), all)).toEqual([]);
    // 두 사람이면 남은 돈과 돌려줄 돈이 그 둘 사이에 나온다.
    const two = () => balances([cost(30_000, "a", "a", "b")]);
    expect(settle(two(), [{ from: "b", to: "a", amount: 10_000 }])).toEqual([
      { from: "b", to: "a", amount: 5_000 },
    ]);
    expect(settle(two(), [{ from: "b", to: "a", amount: 20_000 }])).toEqual([
      { from: "a", to: "b", amount: 5_000 },
    ]);
    expect(
      settle(balances([]), [{ from: "b", to: "a", amount: 13_000 }]),
    ).toEqual([{ from: "a", to: "b", amount: 13_000 }]);
  });

  it("보낸 뒤 새로 쓴 돈은 남은 만큼만 더 보낸다", () => {
    const sent = [{ from: "b", to: "a", amount: 15_000 }];
    const later = balances([
      cost(30_000, "a", "a", "b"),
      cost(4_000, "a", "a", "b"),
    ]);
    expect(settle(later, sent)).toEqual([
      { from: "b", to: "a", amount: 2_000 },
    ]);
  });
});
