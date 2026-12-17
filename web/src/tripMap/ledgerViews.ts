// 공동 가계부를 그릴 모양으로 바꾸는 계산과 입력칸 규칙(결정 0064). React를 가져오지 않는다.

import {
  isExpenseAmount,
  samePeople,
  type Expense,
  type ExpenseFields,
} from "../collab/expenses";
import { withSubject } from "../text/korean";
import { parseWon } from "../trip/price";
import { balances, settle } from "../trip/settlement";

interface PersonLike {
  id: string;
  nickname: string;
  removed?: boolean;
}

const UNKNOWN = "알 수 없는 사람";

/** 쉼표를 넣은 금액. 보낼 돈이라 "1만 2,000원"처럼 줄이지 않는다 */
export function formatAmount(won: number): string {
  return `${won.toLocaleString("ko-KR")}원`;
}

/**
 * 적는 중인 금액 글. 숫자와 쉼표뿐이면 쉼표를 다시 넣는다.
 * 다른 글자가 있으면 그대로 둔다. `-`나 `.`을 말없이 빼면 다른 금액이 된다.
 */
export function typedAmount(text: string): string {
  return /^[\d,]*$/.test(text)
    ? text
        .replace(/,/g, "")
        .replace(/^0+(?=\d)/, "")
        .replace(/\B(?=(\d{3})+$)/g, ",")
    : text;
}

/** 쉼표를 다시 넣은 뒤의 커서 자리. 커서 뒤에 남은 숫자 수를 지킨다 */
export function amountCaret(text: string, digitsAfter: number): number {
  let at = text.length;
  for (let left = digitsAfter; left > 0 && at > 0;) {
    at -= 1;
    if (/\d/.test(text[at]!)) {
      left -= 1;
    }
  }
  // 쉼표 바로 뒤에 멈추면 지우기가 쉼표만 지운다.
  return digitsAfter > 0 && text[at - 1] === "," ? at - 1 : at;
}

/** 입력칸의 값. 처음 보낼 때까지는 틀려도 된다 */
export interface ExpenseDraft {
  text: string;
  amount: string;
  payer: string;
  /** null이면 "모두"다. 넣을 때 지금 여행에 있는 사람으로 바꿔 쓴다 */
  sharers: readonly string[] | null;
  /** Day 번호 글. 없으면 빈 글이다 */
  day: string;
}

export type ExpenseErrors = Partial<
  Record<"text" | "amount" | "sharers", string>
>;

export function newExpenseDraft(meId: string): ExpenseDraft {
  return { text: "", amount: "", payer: meId, sharers: null, day: "" };
}

/** 기간 밖 Day는 없는 것으로 보여 준다. 사람이 고르지 않으면 쓰지 않아서 기간을 늘리면 돌아온다 */
export function expenseDraft(expense: Expense, dayCount: number): ExpenseDraft {
  return {
    text: expense.text,
    amount: typedAmount(String(expense.amount)),
    payer: expense.payer,
    sharers: expense.sharers,
    day:
      expense.day !== null && expense.day <= dayCount
        ? String(expense.day)
        : "",
  };
}

/** 입력칸을 쓸 값으로 바꾼다. `everyone`은 지금 여행에 있는 사람이다 */
export function checkExpenseDraft(
  draft: ExpenseDraft,
  everyone: readonly string[],
): { ok: true; fields: ExpenseFields } | { ok: false; errors: ExpenseErrors } {
  const errors: ExpenseErrors = {};
  const text = draft.text.trim();
  if (text === "") {
    errors.text = "무엇에 썼는지 적어요.";
  }
  const amount = parseWon(draft.amount);
  if (amount === null) {
    errors.amount = "금액을 적어요.";
  } else if (!isExpenseAmount(amount)) {
    // EXPENSE_AMOUNT_MAX가 1억이다.
    errors.amount = "1원부터 1억 원까지 숫자로 적어요.";
  }
  const sharers = draft.sharers ?? everyone;
  if (sharers.length === 0) {
    errors.sharers = "나눌 사람을 한 명 이상 골라요.";
  }
  return isExpenseAmount(amount) && Object.keys(errors).length === 0
    ? {
        ok: true,
        fields: {
          text,
          amount,
          payer: draft.payer,
          sharers,
          day: draft.day === "" ? null : Number(draft.day),
        },
      }
    : { ok: false, errors };
}

/**
 * 고치기를 연 뒤 사람이 바꾼 칸만 남긴다. 그대로 둔 칸은 쓰지 않아서 그사이 남이 고친 값이 남는다.
 */
export function changedFields(
  from: ExpenseFields,
  to: ExpenseFields,
): Partial<ExpenseFields> {
  return {
    ...(to.text !== from.text ? { text: to.text } : {}),
    ...(to.amount !== from.amount ? { amount: to.amount } : {}),
    ...(to.payer !== from.payer ? { payer: to.payer } : {}),
    ...(samePeople(to.sharers, from.sharers) ? {} : { sharers: to.sharers }),
    ...(to.day !== from.day ? { day: to.day } : {}),
  };
}

/** 나눌 사람 아래의 한 줄. 금액을 읽을 수 없으면 null이다 */
export function shareHint(amount: string, people: number): string | null {
  const won = parseWon(amount);
  if (!isExpenseAmount(won) || people < 2) {
    return null;
  }
  const each = Math.floor(won / people);
  return won % people === 0
    ? `한 사람에 ${formatAmount(each)}이에요.`
    : `한 사람에 ${formatAmount(each)}이나 ${formatAmount(each + 1)}이에요.`;
}

export interface PersonOption {
  id: string;
  label: string;
}

/** 지금 여행에 있는 사람의 id. 내보낸 사람은 뺀다 */
export function activePeople(participants: readonly PersonLike[]): string[] {
  return participants.filter((p) => p.removed !== true).map((p) => p.id);
}

/** 고를 사람. 나를 앞에 둔다. 내보낸 사람은 이미 그 줄에 적혀 있을 때(`keep`)만 맨 뒤에 둔다 */
export function personOptions(
  participants: readonly PersonLike[],
  meId: string,
  keep: readonly string[] = [],
): PersonOption[] {
  const active = activePeople(participants);
  const name = namer(participants);
  const gone = [...new Set(keep)].filter((id) => !active.includes(id));
  return [
    ...active.filter((id) => id === meId),
    ...active.filter((id) => id !== meId),
    ...gone,
  ].map((id) => ({
    id,
    label: id === meId ? `${name(id)} (나)` : name(id),
  }));
}

function namer(participants: readonly PersonLike[]): (id: string) => string {
  const byId = new Map(participants.map((p) => [p.id, p]));
  return (id) => {
    const person = byId.get(id);
    if (person === undefined) {
      return UNKNOWN;
    }
    return person.removed === true
      ? `나간 ${person.nickname}`
      : person.nickname;
  };
}

export interface LedgerRow {
  expense: Expense;
  /** `12,000원` */
  amount: string;
  /** `Day 1 · 민지가 냈어요 · 4명 모두 나눠요` */
  note: string;
}

export interface LedgerTransfer {
  from: string;
  to: string;
  amount: string;
  /** 내가 보내거나 받는다 */
  mine: boolean;
}

export interface Ledger {
  /** 늦게 적은 것부터 */
  rows: LedgerRow[];
  total: string;
  myShare: string;
  transfers: LedgerTransfer[];
  /** 단톡방에 붙일 정산 글. 보는 사람에 따라 달라지지 않는다 */
  text: string;
}

export function buildLedger(
  expenses: readonly Expense[],
  participants: readonly PersonLike[],
  meId: string,
  trip: { title: string; dayCount: number },
): Ledger {
  const name = namer(participants);
  const active = activePeople(participants);
  const people = balances(expenses);
  const total = formatAmount(
    expenses.reduce((sum, expense) => sum + expense.amount, 0),
  );
  const transfers = settle(people).map(({ from, to, amount }) => ({
    from: name(from),
    to: name(to),
    amount: formatAmount(amount),
    mine: from === meId || to === meId,
  }));
  return {
    rows: expenses
      .map((expense) => ({
        expense,
        amount: formatAmount(expense.amount),
        note: expenseNote(expense, active, name, meId, trip.dayCount),
      }))
      .reverse(),
    total,
    myShare: formatAmount(people.get(meId)?.share ?? 0),
    transfers,
    text: [
      `${trip.title} 정산`,
      `쓴 돈 ${total}`,
      ...(transfers.length === 0
        ? ["서로 보낼 돈이 없어요."]
        : transfers.map((t) => `${t.from} → ${t.to} ${t.amount}`)),
    ].join("\n"),
  };
}

function expenseNote(
  { payer, sharers, day }: Expense,
  active: readonly string[],
  name: (id: string) => string,
  meId: string,
  dayCount: number,
): string {
  const names = [
    ...sharers.filter((id) => id === meId).map(() => "나"),
    ...active.filter((id) => id !== meId && sharers.includes(id)).map(name),
    ...sharers.filter((id) => id !== meId && !active.includes(id)).map(name),
  ];
  const share =
    names.length === 1
      ? `${names[0] === "나" ? "내" : names[0]} 몫이에요`
      : samePeople(sharers, active)
        ? `${names.length}명 모두 나눠요`
        : `${names.length}명이 나눠요: ${names.join(", ")}`;
  return [
    ...(day !== null && day <= dayCount ? [`Day ${day}`] : []),
    payer === meId ? "내가 냈어요" : `${withSubject(name(payer))} 냈어요`,
    share,
  ].join(" · ");
}

/** 가계부에 나오는 참여자 id. 목록에 없는 사람이 있으면 참여자를 다시 받는다(결정 0008) */
export function ledgerPeople(expenses: readonly Expense[]): string[] {
  return expenses.flatMap((expense) => [expense.payer, ...expense.sharers]);
}
