// 공동 가계부를 그릴 모양으로 바꾸는 계산과 입력칸 규칙(결정 0064, 0094, 0100). React를 가져오지 않는다.

import type { Role } from "../auth/participantToken";
import {
  isExpenseAmount,
  samePeople,
  type Expense,
  type ExpenseCategory,
  type ExpenseFields,
} from "../collab/expenses";
import { isMoney, KRW, moneyWon, sameMoney, type Money } from "../collab/money";
import type { Payment } from "../collab/payments";
import { withSubject } from "../text/korean";
import { rateUnit } from "../trip/currencies";
import {
  amountInputText,
  currencyDigits,
  formatMoney,
  moneyText,
  parseForeignAmount,
  parseRate,
  rateText,
  shareTexts,
  totalsByCurrency,
  wonText,
} from "../trip/moneyText";
import { isTraveler } from "../trip/participants";
import { parseWon } from "../trip/price";
import { EXPENSE_CATEGORY_LABELS } from "../trip/ledgerStats";
import { balances, settle } from "../trip/settlement";

interface PersonLike {
  id: string;
  nickname: string;
  removed?: boolean;
  role?: Role;
}

const UNKNOWN = "알 수 없는 사람";

/** 쉼표를 넣은 원 금액. 보낼 돈이라 "1만 2,000원"처럼 줄이지 않는다 */
export function formatAmount(won: number): string {
  return wonText(won);
}

/**
 * 적는 중인 금액 글. 숫자와 쉼표(소수 자리가 있는 통화는 소수점 하나까지)뿐이면 쉼표를 다시 넣는다.
 * 다른 글자가 있으면 그대로 둔다. `-`나 `.`을 말없이 빼면 다른 금액이 된다.
 */
export function typedAmount(text: string, decimals = 0): string {
  const match =
    decimals > 0 ? /^([\d,]*)(\.\d*)?$/.exec(text) : /^([\d,]*)$/.exec(text);
  if (!match) {
    return text;
  }
  const whole = match[1]!
    .replace(/,/g, "")
    .replace(/^0+(?=\d)/, "")
    .replace(/\B(?=(\d{3})+$)/g, ",");
  return whole + (match[2] ?? "");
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
  /** 그 통화의 큰 단위로 적은 금액 글 */
  amount: string;
  /** ISO 4217. 원은 "KRW"다 */
  currency: string;
  /** 환율 칸의 글. 적는 단위(`rateUnit`)마다 몇 원인지다. 원이면 쓰지 않는다 */
  rate: string;
  payer: string;
  /** null이면 "모두"다. 넣을 때 같이 가는 사람(`activePeople`)으로 바꿔 쓴다 */
  sharers: readonly string[] | null;
  /** Day 번호 글. 없으면 빈 글이다 */
  day: string;
  /** 분류. 고르지 않았으면 null이다(결정 0099) */
  category: ExpenseCategory | null;
}

export type ExpenseErrors = Partial<
  Record<"text" | "amount" | "rate" | "sharers", string>
>;

/** 새 줄. 통화는 해외 여행이면 그 나라 통화, 국내면 원이다. 환율은 폼이 불러와 채운다 */
export function newExpenseDraft(
  meId: string,
  currency: string = KRW,
): ExpenseDraft {
  return {
    text: "",
    amount: "",
    currency,
    rate: "",
    payer: meId,
    sharers: null,
    day: "",
    category: null,
  };
}

/** 기간 밖 Day는 없는 것으로 보여 준다. 사람이 고르지 않으면 쓰지 않아서 기간을 늘리면 돌아온다 */
export function expenseDraft(expense: Expense, dayCount: number): ExpenseDraft {
  const { money } = expense;
  return {
    text: expense.text,
    amount:
      money.currency === KRW
        ? typedAmount(String(money.amount))
        : amountInputText(money),
    currency: money.currency,
    rate:
      money.currency === KRW
        ? ""
        : rateText(money.rate, rateUnit(money.currency)),
    payer: expense.payer,
    sharers: expense.sharers,
    day:
      expense.day !== null && expense.day <= dayCount
        ? String(expense.day)
        : "",
    category: expense.category,
  };
}

/** 고치기를 연 때의 줄 */
export interface OpenedExpense {
  /** 폼에 넣을 초안 */
  draft: ExpenseDraft;
  /**
   * 사람이 바꾼 칸을 가릴 기준값. 초안 글을 다시 읽지 않고 줄에서 바로 만든다.
   * 소수 자리 표는 브라우저마다 달라서 읽기가 실패하면 모든 칸을 쓰게 된다. 기간 밖 Day만 null이다.
   */
  fields: ExpenseFields;
}

export function openExpense(expense: Expense, dayCount: number): OpenedExpense {
  const draft = expenseDraft(expense, dayCount);
  return {
    draft,
    fields: {
      text: expense.text,
      money: expense.money,
      payer: expense.payer,
      sharers: expense.sharers,
      day: draft.day === "" ? null : expense.day,
      category: expense.category,
    },
  };
}

/**
 * 금액 칸과 환율 칸을 돈으로 바꾼다. 고치는 중이면 연 때와 같은 통화에서 글이 그대로인 금액과 환율은
 * 다시 읽지 않고 그 줄의 값을 쓴다. 소수 자리 검사는 사람이 새로 친 금액에만 한다.
 */
export function draftMoney(
  draft: Pick<ExpenseDraft, "amount" | "currency" | "rate">,
  opened: OpenedExpense | null = null,
):
  | { ok: true; money: Money }
  | { ok: false; errors: Pick<ExpenseErrors, "amount" | "rate"> } {
  const kept =
    opened !== null && draft.currency === opened.draft.currency
      ? {
          amount:
            draft.amount === opened.draft.amount
              ? opened.fields.money.amount
              : null,
          rate:
            draft.rate === opened.draft.rate ? opened.fields.money.rate : null,
        }
      : { amount: null, rate: null };
  if (draft.currency === KRW) {
    const amount = kept.amount ?? parseWon(draft.amount);
    if (amount === null) {
      return { ok: false, errors: { amount: "금액을 적어요." } };
    }
    // EXPENSE_AMOUNT_MAX가 1억이다.
    return isExpenseAmount(amount)
      ? { ok: true, money: { currency: KRW, amount, rate: 1 } }
      : { ok: false, errors: { amount: "1원부터 1억 원까지 숫자로 적어요." } };
  }
  const errors: Pick<ExpenseErrors, "amount" | "rate"> = {};
  const amount =
    kept.amount ?? parseForeignAmount(draft.amount, draft.currency);
  if (amount === null) {
    errors.amount = "금액을 적어요.";
  } else if (amount === "format") {
    errors.amount = "금액을 숫자로 적어요.";
  } else if (amount === "decimals") {
    const digits = currencyDigits(draft.currency);
    errors.amount =
      digits === 0
        ? "소수점 없이 적어요."
        : `소수점 아래 ${digits}자리까지 적어요.`;
  }
  const rate = kept.rate ?? parseRate(draft.rate, rateUnit(draft.currency));
  if (rate === null) {
    errors.rate = "환율을 적어요.";
  } else if (rate === undefined) {
    errors.rate = "환율을 숫자로 적어요.";
  }
  if (typeof amount !== "number" || typeof rate !== "number") {
    return { ok: false, errors };
  }
  const money = { currency: draft.currency, amount, rate };
  return isMoney(money)
    ? { ok: true, money }
    : {
        ok: false,
        errors: { amount: "원화로 1원부터 1억 원까지 적을 수 있어요." },
      };
}

/** 입력칸을 쓸 값으로 바꾼다. `everyone`은 같이 가는 사람(`activePeople`)이다. 고칠 때는 연 줄을 넘긴다 */
export function checkExpenseDraft(
  draft: ExpenseDraft,
  everyone: readonly string[],
  opened: OpenedExpense | null = null,
): { ok: true; fields: ExpenseFields } | { ok: false; errors: ExpenseErrors } {
  const errors: ExpenseErrors = {};
  const text = draft.text.trim();
  if (text === "") {
    errors.text = "무엇에 썼는지 적어요.";
  }
  const money = draftMoney(draft, opened);
  if (!money.ok) {
    Object.assign(errors, money.errors);
  }
  const sharers = draft.sharers ?? everyone;
  if (sharers.length === 0) {
    errors.sharers = "나눌 사람을 한 명 이상 골라요.";
  }
  return money.ok && Object.keys(errors).length === 0
    ? {
        ok: true,
        fields: {
          text,
          money: money.money,
          payer: draft.payer,
          sharers,
          day: draft.day === "" ? null : Number(draft.day),
          category: draft.category,
        },
      }
    : { ok: false, errors };
}

/**
 * 고치기를 연 뒤 사람이 바꾼 칸만 남긴다. 그대로 둔 칸은 쓰지 않아서 그사이 남이 고친 값이 남는다.
 * 통화, 금액, 환율은 한 칸이다. `from`은 `openExpense`의 `fields`다.
 */
export function changedFields(
  from: ExpenseFields,
  to: ExpenseFields,
): Partial<ExpenseFields> {
  return {
    ...(to.text !== from.text ? { text: to.text } : {}),
    ...(sameMoney(to.money, from.money) ? {} : { money: to.money }),
    ...(to.payer !== from.payer ? { payer: to.payer } : {}),
    ...(samePeople(to.sharers, from.sharers) ? {} : { sharers: to.sharers }),
    ...(to.day !== from.day ? { day: to.day } : {}),
    ...((to.category ?? null) !== (from.category ?? null)
      ? { category: to.category ?? null }
      : {}),
  };
}

/** 원이 아닌 통화일 때 금액 아래의 한 줄. 금액과 환율을 읽을 수 없으면 null이다 */
export function wonHint(
  draft: Pick<ExpenseDraft, "amount" | "currency" | "rate">,
  opened: OpenedExpense | null = null,
): string | null {
  if (draft.currency === KRW) {
    return null;
  }
  const money = draftMoney(draft, opened);
  return money.ok ? `원화로 ${wonText(moneyWon(money.money))}이에요.` : null;
}

/** 이 여행에서 마지막에 적은 같은 통화의 환율(1단위). 환율을 불러오지 못할 때 쓴다 */
export function lastRate(
  expenses: readonly Expense[],
  currency: string,
): number | null {
  return (
    expenses.findLast((expense) => expense.money.currency === currency)?.money
      .rate ?? null
  );
}

/** 나눌 사람 아래의 한 줄. 그 통화로 나눈 몫이다. 금액을 읽을 수 없으면 null이다 */
export function shareHint(
  amount: string,
  people: number,
  currency: string = KRW,
): string | null {
  if (people < 2) {
    return null;
  }
  let shares: string[];
  if (currency === KRW) {
    const won = parseWon(amount);
    if (!isExpenseAmount(won)) {
      return null;
    }
    const each = Math.floor(won / people);
    shares =
      won % people === 0
        ? [formatAmount(each)]
        : [formatAmount(each), formatAmount(each + 1)];
  } else {
    const value = parseForeignAmount(amount, currency);
    if (typeof value !== "number" || !(value > 0)) {
      return null;
    }
    shares = shareTexts({ currency, amount: value }, people);
  }
  return shares.length === 1
    ? `한 사람에 ${shares[0]}이에요.`
    : `한 사람에 ${shares[0]}이나 ${shares[1]}이에요.`;
}

export interface PersonOption {
  id: string;
  label: string;
}

/**
 * `모두`가 고르는 사람의 id. 지금 여행에 있고 같이 가는 사람이다.
 * 내보낸 사람과 보기 권한인 사람은 뺀다(결정 0064, 0103).
 */
export function activePeople(participants: readonly PersonLike[]): string[] {
  return participants.filter(isTraveler).map((p) => p.id);
}

/**
 * 고를 사람. 나를 앞에 둔다. 내보낸 사람과 보기 권한인 사람은
 * 이미 그 줄에 적혀 있을 때(`keep`)만 맨 뒤에 둔다.
 */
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

/** 참여자 id의 이름. 내보낸 사람은 `나간 서연`, 목록에 없는 사람은 `알 수 없는 사람`이다 */
export function namer(
  participants: readonly PersonLike[],
): (id: string) => string {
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
  /** `12,000원`, `JP¥4,800` */
  amount: string;
  /** 원이 아닌 통화면 원화로 바꾼 값(`39,910원`). 원이면 null이다 */
  won: string | null;
  /** `식비 · Day 1 · 민지가 냈어요 · 4명 모두 나눠요` */
  note: string;
}

export interface LedgerTransfer {
  from: string;
  to: string;
  amount: string;
  /** 내가 보내거나 받는다 */
  mine: boolean;
  /** `보냈어요`를 누르면 적을 값. 참여자 id와 원이다(결정 0100) */
  payment: { from: string; to: string; won: number };
  /** 받는 사람이 나다. 단추가 `받았어요`다 */
  toMe: boolean;
}

/** 정산대로 보낸 돈 한 줄(결정 0100) */
export interface LedgerPaymentRow {
  payment: Payment;
  from: string;
  to: string;
  amount: string;
  /** `12월 22일 · 준호가 적었어요 · 확인 전` */
  note: string;
  /** 받은 사람이 나이고 아직 받았다고 하지 않았다 */
  awaitingMe: boolean;
}

export interface Ledger {
  /** 늦게 적은 것부터 */
  rows: LedgerRow[];
  /** 원화로 바꾼 값의 합 */
  total: string;
  /** 원이 아닌 줄이 있으면 통화마다 원래 금액의 합(`JP¥48,000 · 35,000원`). 없으면 null이다 */
  currencies: string | null;
  myShare: string;
  /** 이미 보낸 돈을 뺀 남은 정산 */
  transfers: LedgerTransfer[];
  /** 정산대로 보낸 돈. 최근에 적은 것부터 */
  payments: LedgerPaymentRow[];
  /** 보낸 돈이 있고 남은 정산이 없다 */
  settled: boolean;
  /** 단톡방에 붙일 정산 글. 보는 사람에 따라 달라지지 않는다 */
  text: string;
}

export function buildLedger(
  expenses: readonly Expense[],
  participants: readonly PersonLike[],
  meId: string,
  trip: { title: string; dayCount: number },
  /** 정산대로 보낸 돈. 정산에만 넣고 쓴 돈의 합과 몫에는 넣지 않는다(결정 0100) */
  payments: readonly Payment[] = [],
): Ledger {
  const name = namer(participants);
  const active = activePeople(participants);
  // 정산은 원화로만 한다. 줄마다 원화로 바꾼 값을 원 단위로 나눈다(결정 0094).
  const people = balances(
    expenses.map(({ won, payer, sharers }) => ({
      amount: won,
      payer,
      sharers,
    })),
  );
  const total = formatAmount(
    expenses.reduce((sum, expense) => sum + expense.won, 0),
  );
  const currencies = expenses.some((e) => e.money.currency !== KRW)
    ? totalsByCurrency(expenses.map((e) => e.money))
        .map((t) => moneyText(t.currency, t.amount))
        .join(" · ")
    : null;
  const transfers = settle(
    people,
    payments.map(({ from, to, won }) => ({ from, to, amount: won })),
  ).map(({ from, to, amount }) => ({
    from: name(from),
    to: name(to),
    amount: formatAmount(amount),
    mine: from === meId || to === meId,
    payment: { from, to, won: amount },
    toMe: to === meId,
  }));
  const settled = payments.length > 0 && transfers.length === 0;
  return {
    rows: expenses
      .map((expense) => ({
        expense,
        amount: formatMoney(expense.money),
        won: expense.money.currency === KRW ? null : formatAmount(expense.won),
        note: expenseNote(expense, active, name, meId, trip.dayCount),
      }))
      .reverse(),
    total,
    currencies,
    myShare: formatAmount(people.get(meId)?.share ?? 0),
    transfers,
    payments: payments
      .map((payment) => ({
        payment,
        from: name(payment.from),
        to: name(payment.to),
        amount: formatAmount(payment.won),
        note: paymentNote(payment, name, meId),
        awaitingMe: payment.to === meId && payment.received === null,
      }))
      .reverse(),
    settled,
    text: [
      `${trip.title} 정산`,
      currencies === null ? `쓴 돈 ${total}` : `쓴 돈 ${total} (${currencies})`,
      ...(settled
        ? ["정산을 다 마쳤어요."]
        : transfers.length === 0
          ? ["서로 보낼 돈이 없어요."]
          : transfers.map((t) => `${t.from} → ${t.to} ${t.amount}`)),
      // 보낸 돈은 적은 순서로 붙인다.
      ...(payments.length === 0
        ? []
        : [
            "보낸 돈",
            ...payments.map(
              (p) => `${name(p.from)} → ${name(p.to)} ${formatAmount(p.won)}`,
            ),
          ]),
    ].join("\n"),
  };
}

/** 이 기기의 시간대로 본 날짜. `12월 22일` */
export function paymentDate(at: number): string {
  const date = new Date(at);
  return `${date.getMonth() + 1}월 ${date.getDate()}일`;
}

/** 보낸 돈 아래의 한 줄. 날짜, 적은 사람, 받았는지 */
function paymentNote(
  { to, by, at, received }: Payment,
  name: (id: string) => string,
  meId: string,
): string {
  const who = by === meId ? "내가" : withSubject(name(by));
  return [
    paymentDate(at),
    ...(by === to
      ? [`${who} 받았어요`]
      : [`${who} 적었어요`, received === null ? "확인 전" : "받았어요"]),
  ].join(" · ");
}

function expenseNote(
  { payer, sharers, day, category }: Expense,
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
    ...(category === null ? [] : [EXPENSE_CATEGORY_LABELS[category]]),
    ...(day !== null && day <= dayCount ? [`Day ${day}`] : []),
    payer === meId ? "내가 냈어요" : `${withSubject(name(payer))} 냈어요`,
    share,
  ].join(" · ");
}

/** 가계부에 나오는 참여자 id. 목록에 없는 사람이 있으면 참여자를 다시 받는다(결정 0008) */
export function ledgerPeople(
  expenses: readonly Expense[],
  payments: readonly Payment[] = [],
): string[] {
  return [
    ...expenses.flatMap((expense) => [expense.payer, ...expense.sharers]),
    ...payments.flatMap(({ from, to, by }) => [from, to, by]),
  ];
}
