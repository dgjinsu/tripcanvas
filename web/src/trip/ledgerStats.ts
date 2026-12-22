// 가계부 통계와 예산 견주기(결정 0099). React와 Yjs를 가져오지 않는다.
// 모두 쓴 돈의 목록에서 그때그때 계산하고 저장하지 않는다. 금액은 줄마다 원화로 바꾼 값(`won`)이다(결정 0094).
// 그래서 어느 통계든 합은 쓴 돈의 합과 같다.
import type { Budget } from "../collab/budget";
import {
  EXPENSE_CATEGORIES,
  type Expense,
  type ExpenseCategory,
} from "../collab/expenses";
import { balances, type Balance } from "./settlement";

/** 분류의 화면 글. 장소 카테고리와 다르게 돈의 말로 쓴다 */
export const EXPENSE_CATEGORY_LABELS: Readonly<
  Record<ExpenseCategory, string>
> = {
  food: "식비",
  transport: "교통",
  lodging: "숙소",
  ticket: "입장료",
  shopping: "쇼핑",
  other: "기타",
};

export function categoryLabel(category: ExpenseCategory | null): string {
  return category === null ? "분류 없음" : EXPENSE_CATEGORY_LABELS[category];
}

export interface StatTotal<K> {
  key: K;
  /** 원화 합 */
  won: number;
  /** 줄 수 */
  count: number;
}

function add<K>(totals: Map<K, StatTotal<K>>, key: K, won: number): void {
  const found = totals.get(key) ?? { key, won: 0, count: 0 };
  found.won += won;
  found.count += 1;
  totals.set(key, found);
}

/** 쓴 돈의 원화 합 */
export function totalWon(expenses: readonly Pick<Expense, "won">[]): number {
  return expenses.reduce((sum, expense) => sum + expense.won, 0);
}

/** 분류마다의 합. `EXPENSE_CATEGORIES` 차례이고 분류 없음(null)이 맨 뒤다. 줄이 없는 분류는 뺀다 */
export function categoryTotals(
  expenses: readonly Pick<Expense, "won" | "category">[],
): StatTotal<ExpenseCategory | null>[] {
  const totals = new Map<
    ExpenseCategory | null,
    StatTotal<ExpenseCategory | null>
  >();
  for (const { won, category } of expenses) {
    add(totals, category, won);
  }
  return [...EXPENSE_CATEGORIES, null]
    .map((key) => totals.get(key))
    .filter((total) => total !== undefined);
}

/**
 * Day마다의 합. Day 1부터 차례이고 Day 없음(null)이 맨 뒤다. 줄이 없는 Day는 뺀다.
 * 기간 밖 Day는 목록 줄처럼 Day가 없는 것으로 센다(결정 0064).
 */
export function dayTotals(
  expenses: readonly Pick<Expense, "won" | "day">[],
  dayCount: number,
): StatTotal<number | null>[] {
  const totals = new Map<number | null, StatTotal<number | null>>();
  for (const { won, day } of expenses) {
    add(totals, day !== null && day <= dayCount ? day : null, won);
  }
  return [...totals.values()].sort(
    (a, b) =>
      (a.key ?? Number.POSITIVE_INFINITY) - (b.key ?? Number.POSITIVE_INFINITY),
  );
}

/** 사람마다 낸 돈과 몫(그 사람이 쓴 돈). 정산과 같은 계산이다 */
export function personTotals(
  expenses: readonly Pick<Expense, "won" | "payer" | "sharers">[],
): ReadonlyMap<string, Balance> {
  return balances(
    expenses.map(({ won, payer, sharers }) => ({
      amount: won,
      payer,
      sharers,
    })),
  );
}

export interface BudgetUse {
  /** 예산과 견준 돈. 여행 전체면 쓴 돈의 합, 한 사람당이면 그 사람의 몫이다 */
  used: number;
  /** 남은 돈. 넘었으면 음수다 */
  left: number;
}

/** 예산을 얼마나 썼나. 한 사람당 예산은 `person`의 몫과 견준다 */
export function budgetUse(
  budget: Budget,
  expenses: readonly Pick<Expense, "won" | "payer" | "sharers">[],
  person: string,
): BudgetUse {
  const used =
    budget.per === "trip"
      ? totalWon(expenses)
      : (personTotals(expenses).get(person)?.share ?? 0);
  return { used, left: budget.amount - used };
}
