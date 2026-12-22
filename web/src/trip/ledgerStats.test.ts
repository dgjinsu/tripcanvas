import { describe, expect, it } from "vitest";
import type { Expense } from "../collab/expenses";
import { won } from "../collab/money";
import {
  budgetUse,
  categoryLabel,
  categoryTotals,
  dayTotals,
  personTotals,
  totalWon,
} from "./ledgerStats";

const row = (id: string, patch: Partial<Expense> = {}): Expense => ({
  id,
  text: id,
  money: won(patch.won ?? 10_000),
  won: 10_000,
  payer: "u1",
  sharers: ["u1", "u2"],
  day: null,
  category: null,
  ...patch,
});

describe("가계부 통계 (결정 0099)", () => {
  it("분류마다 원화로 더한다. 정한 차례이고 분류 없음이 맨 뒤다. 없는 분류는 뺀다", () => {
    const expenses = [
      row("a", { category: "shopping", won: 3_000 }),
      row("b", { won: 1_500 }),
      row("c", { category: "food", won: 20_000 }),
      row("d", { category: "shopping", won: 4_000 }),
    ];
    expect(categoryTotals(expenses)).toEqual([
      { key: "food", won: 20_000, count: 1 },
      { key: "shopping", won: 7_000, count: 2 },
      { key: null, won: 1_500, count: 1 },
    ]);
    expect(categoryTotals(expenses).reduce((sum, t) => sum + t.won, 0)).toBe(
      totalWon(expenses),
    );
    expect(categoryLabel("ticket")).toBe("입장료");
    expect(categoryLabel(null)).toBe("분류 없음");
  });

  it("Day마다 더한다. 기간 밖 Day와 Day 없는 줄은 맨 뒤의 Day 없음이다", () => {
    const expenses = [
      row("a", { day: 3, won: 5_000 }),
      row("b", { day: 1, won: 7_000 }),
      row("c", { day: 9, won: 1_000 }),
      row("d", { won: 2_000 }),
      row("e", { day: 3, won: 6_000 }),
    ];
    expect(dayTotals(expenses, 3)).toEqual([
      { key: 1, won: 7_000, count: 1 },
      { key: 3, won: 11_000, count: 2 },
      { key: null, won: 3_000, count: 2 },
    ]);
    expect(dayTotals([], 3)).toEqual([]);
  });

  it("사람마다 낸 돈과 몫은 정산과 같다. 남는 원은 낸 사람이 먼저 맡는다", () => {
    const totals = personTotals([
      row("a", { won: 10_001, payer: "u2", sharers: ["u1", "u2", "u3"] }),
      row("b", { won: 3_000, payer: "u1", sharers: ["u1"] }),
    ]);
    expect(Object.fromEntries(totals)).toEqual({
      u1: { paid: 3_000, share: 3_334 + 3_000 },
      u2: { paid: 10_001, share: 3_334 },
      u3: { paid: 0, share: 3_333 },
    });
  });

  it("여행 전체 예산은 쓴 돈의 합과, 한 사람당 예산은 그 사람의 몫과 견준다", () => {
    const expenses = [
      row("a", { won: 90_000, sharers: ["u1", "u2", "u3"] }),
      row("b", { won: 20_000, payer: "u2", sharers: ["u2"] }),
    ];
    expect(budgetUse({ amount: 100_000, per: "trip" }, expenses, "u1")).toEqual(
      { used: 110_000, left: -10_000 },
    );
    expect(
      budgetUse({ amount: 40_000, per: "person" }, expenses, "u1"),
    ).toEqual({ used: 30_000, left: 10_000 });
    expect(
      budgetUse({ amount: 40_000, per: "person" }, expenses, "u2"),
    ).toEqual({ used: 50_000, left: -10_000 });
    // 아무것도 나누지 않은 사람은 몫이 0원이다.
    expect(
      budgetUse({ amount: 40_000, per: "person" }, expenses, "u9"),
    ).toEqual({ used: 0, left: 40_000 });
  });
});
