// 가계부의 예산과 통계를 그릴 글(결정 0099). React를 가져오지 않는다.
// 계산은 trip/ledgerStats.ts가 한다. 금액은 가계부 규칙대로 쉼표를 넣어 다 적는다.

import {
  isBudgetAmount,
  sameBudget,
  type Budget,
  type BudgetPer,
} from "../collab/budget";
import type { Expense } from "../collab/expenses";
import { dayColor } from "../trip/dayColors";
import { formatDate, type TripDay } from "../trip/days";
import {
  budgetUse,
  categoryLabel,
  categoryTotals,
  dayTotals,
  personTotals,
  totalWon,
} from "../trip/ledgerStats";
import { GONE_COLOR } from "../trip/participants";
import { activePeople, formatAmount, namer, typedAmount } from "./ledgerViews";

interface PersonLike {
  id: string;
  nickname: string;
  color?: string;
  removed?: boolean;
}

export const BUDGET_PER_LABELS: Readonly<Record<BudgetPer, string>> = {
  trip: "여행 전체",
  person: "한 사람당",
};

/** 전체에서 차지하는 비율. 정수로 반올림하고, 0이 되지만 돈이 있으면 "1% 미만"이다 */
export function percentText(part: number, total: number): string {
  if (total <= 0) {
    return "0%";
  }
  const percent = Math.round((part * 100) / total);
  return percent === 0 && part > 0 ? "1% 미만" : `${percent}%`;
}

/** 남은 돈이나 넘은 돈의 한 줄 */
export function leftText(left: number): string {
  if (left > 0) {
    return `${formatAmount(left)} 남았어요.`;
  }
  return left === 0 ? "예산을 다 썼어요." : `${formatAmount(-left)} 넘었어요.`;
}

export interface BudgetView {
  /** `여행 전체`, `한 사람당` */
  per: string;
  /** 막대를 채울 비율. 0부터 1까지다 */
  fill: number;
  over: boolean;
  /** `예산 1,200,000원 중 647,200원 썼어요.` */
  used: string;
  /** `552,800원 남았어요.`, `52,800원 넘었어요.` */
  left: string;
  /** 한 사람당 예산을 넘은 다른 사람. 없으면 null이다 */
  overPeople: string | null;
}

export function buildBudgetView(
  budget: Budget,
  expenses: readonly Expense[],
  participants: readonly PersonLike[],
  meId: string,
): BudgetView {
  const { used, left } = budgetUse(budget, expenses, meId);
  const amount = formatAmount(budget.amount);
  let overPeople: string | null = null;
  if (budget.per === "person") {
    const name = namer(participants);
    const over = [...personTotals(expenses)]
      .filter(([id, { share }]) => id !== meId && share > budget.amount)
      .map(([id]) => id);
    overPeople =
      over.length === 0
        ? null
        : `예산을 넘은 사람: ${orderPeople(over, participants, meId)
            .map(name)
            .join(", ")}`;
  }
  return {
    per: BUDGET_PER_LABELS[budget.per],
    fill: Math.min(used / budget.amount, 1),
    over: left < 0,
    used:
      budget.per === "trip"
        ? `예산 ${amount} 중 ${formatAmount(used)} 썼어요.`
        : `한 사람 예산 ${amount} 중 내 몫은 ${formatAmount(used)}이에요.`,
    left: leftText(left),
    overPeople,
  };
}

export interface StatRow {
  key: string;
  label: string;
  /** `647,200원` */
  amount: string;
  /** 막대를 채울 비율. 가장 큰 줄이 1이다 */
  fill: number;
  /** 막대 색. null이면 CSS의 기본 색이다 */
  color: string | null;
  /** 금액 옆의 작은 글. `34% · 3건`, `낸 돈 280,000원` */
  detail: string;
  /** 한 사람당 예산이 있을 때 사람의 남은 돈이나 넘은 돈. 없으면 null이다 */
  budget: string | null;
  over: boolean;
}

export interface LedgerStats {
  categories: StatRow[];
  days: StatRow[];
  people: StatRow[];
}

/** 나, 지금 여행에 있는 사람(참여자 목록 차례), 나머지(id 차례) 순서로 세운다 */
function orderPeople(
  ids: readonly string[],
  participants: readonly PersonLike[],
  meId: string,
): string[] {
  const active = activePeople(participants);
  const set = new Set(ids);
  return [
    ...(set.has(meId) ? [meId] : []),
    ...active.filter((id) => id !== meId && set.has(id)),
    ...[...set]
      .filter((id) => id !== meId && !active.includes(id))
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
  ];
}

export function buildLedgerStats(
  expenses: readonly Expense[],
  participants: readonly PersonLike[],
  meId: string,
  days: readonly TripDay[],
  budget: Budget | null,
): LedgerStats {
  const total = totalWon(expenses);
  const fillOf = (values: readonly number[]) => {
    const max = Math.max(0, ...values);
    return (won: number) => (max === 0 ? 0 : won / max);
  };

  const byCategory = categoryTotals(expenses);
  const categoryFill = fillOf(byCategory.map((t) => t.won));
  const categories = byCategory.map(({ key, won, count }) => ({
    key: key ?? "none",
    label: categoryLabel(key),
    amount: formatAmount(won),
    fill: categoryFill(won),
    color: null,
    detail: `${percentText(won, total)} · ${count}건`,
    budget: null,
    over: false,
  }));

  const byDay = dayTotals(expenses, days.length);
  const dayFill = fillOf(byDay.map((t) => t.won));
  const dayRows = byDay.map(({ key, won, count }) => {
    const date = key === null ? undefined : days[key - 1]?.date;
    return {
      key: key === null ? "none" : String(key),
      label:
        key === null
          ? "Day 없음"
          : date === undefined
            ? `Day ${key}`
            : `Day ${key} · ${formatDate(date)}`,
      amount: formatAmount(won),
      fill: dayFill(won),
      color: key === null ? null : dayColor(key),
      detail: `${percentText(won, total)} · ${count}건`,
      budget: null,
      over: false,
    };
  });

  const totals = personTotals(expenses);
  const name = namer(participants);
  const colors = new Map(participants.map((p) => [p.id, p.color]));
  const active = activePeople(participants);
  // 지금 여행에 있는 사람은 0원이어도 적는다. 나머지는 돈이 있을 때만 적는다.
  const ids = orderPeople(
    [
      ...active,
      ...[...totals]
        .filter(([, t]) => t.paid > 0 || t.share > 0)
        .map(([id]) => id),
    ],
    participants,
    meId,
  );
  const personFill = fillOf(ids.map((id) => totals.get(id)?.share ?? 0));
  const people = ids.map((id) => {
    const { paid, share } = totals.get(id) ?? { paid: 0, share: 0 };
    const left = budget?.per === "person" ? budget.amount - share : null;
    return {
      key: id,
      label: id === meId ? `${name(id)} (나)` : name(id),
      amount: formatAmount(share),
      fill: personFill(share),
      color: colors.get(id) ?? GONE_COLOR,
      detail: `낸 돈 ${formatAmount(paid)}`,
      budget: left === null ? null : leftText(left),
      over: left !== null && left < 0,
    };
  });

  return { categories, days: dayRows, people };
}

/** 예산 폼의 값 */
export interface BudgetDraft {
  amount: string;
  per: BudgetPer;
}

/** 예산이 없으면 빈 금액에 여행 전체다 */
export function budgetDraft(budget: Budget | null): BudgetDraft {
  return budget === null
    ? { amount: "", per: "trip" }
    : { amount: typedAmount(String(budget.amount)), per: budget.per };
}

/**
 * 예산 폼에서 저장할 값. 폼을 연 때와 같으면 null이라 쓰지 않는다.
 * 지금 문서의 값과 견주면 폼을 연 뒤 남이 바꾼 예산을 내가 그대로 저장해 덮는다.
 */
export function budgetToSave(
  opened: Budget | null,
  next: Budget,
): Budget | null {
  return sameBudget(opened, next) ? null : next;
}

/** 폼을 연 뒤 남이 예산을 바꾸거나 지웠을 때 폼에 띄우는 글. 그대로면 null이다 */
export function budgetChangedNote(
  opened: Budget | null,
  now: Budget | null,
): string | null {
  if (sameBudget(opened, now)) {
    return null;
  }
  return now === null
    ? "폼을 연 뒤 다른 사람이 예산을 지웠어요."
    : `폼을 연 뒤 다른 사람이 예산을 바꿨어요. 지금은 ${BUDGET_PER_LABELS[now.per]} ${formatAmount(now.amount)}이에요.`;
}

export function checkBudgetDraft(
  draft: BudgetDraft,
): { ok: true; budget: Budget } | { ok: false; error: string } {
  // 1억 원이 넘을 수 있어서 1박 가격의 parseWon을 쓰지 않는다. 숫자와 쉼표만 받는다.
  const text = draft.amount.replace(/[\s,]/g, "");
  if (text === "") {
    return { ok: false, error: "예산을 적어요." };
  }
  const amount = /^\d+$/.test(text) ? Number(text) : Number.NaN;
  return isBudgetAmount(amount)
    ? { ok: true, budget: { amount, per: draft.per } }
    : { ok: false, error: "1원부터 10억 원까지 숫자로 적어요." };
}
