import { generateKeyBetween } from "fractional-indexing";
import type * as Y from "yjs";
import {
  isWon,
  moneyValue,
  moneyWon,
  readMoney,
  sameMoney,
  WON_MAX,
  type Money,
} from "./money";
import { compareOrder } from "./packing";
import { compareText, isOrderKey } from "./route";
import { tripMaps, type WriteOrigin } from "./tripDoc";

// 공동 가계부는 결정 0064를 따른다. 한 줄의 값을 맵 다섯 개에 나눠 쓴다. 키는 모두 지출 id다.
//
// - `expenseItems`: `{ text, order }` 한 값. 글을 고치면 통째로 바꾼다. 순서는 바꾸지 않는다.
// - `expenseAmounts`: 돈(결정 0094). 원이면 금액(원) 정수, 다른 통화면 `{ currency, amount, rate }` 한 값이다.
//   꼴과 범위는 `money.ts`가 정한다. 이 결정 전의 화면은 정수만 읽어서 다른 통화의 줄을 보지 못한다.
// - `expensePayers`: 낸 참여자 id.
// - `expenseSharers`: 나눌 참여자 id의 배열 한 값. "모두"라고 쓰지 않고 적을 때의 사람을 모두 적는다.
// - `expenseDays`: Day 번호. 없으면 키가 없다.
// - `expenseCategories`: 분류 코드(결정 0099). 없으면 키가 없다. 이 결정 전의 화면은 읽지도 지우지도 않는다.
//
// 앞의 네 값이 모두 맞아야 한 줄로 읽는다. 하나라도 없으면 셈할 수 없다. Day와 분류는 틀려도 없는 것으로 읽는다.
// 그래서 한 사람이 지우는 동안 남이 한 칸을 고치면 지운 것이 남는다. 고친 값은 남아 있다가 지우기를 되돌리면 함께 나온다.
// 정산은 쓰지 않는다. `trip/settlement.ts`가 이 목록의 원화 값(`won`)으로 계산한다.

/** 글은 앞뒤 공백을 지우고 이 길이까지 받는다. 길이는 JS 문자열 길이로 센다 */
export const EXPENSE_TEXT_MAX = 100;

/** 한 줄에 적을 수 있는 가장 큰 금액(원). 다른 통화는 원화로 바꾼 값이 이만큼까지다 */
export const EXPENSE_AMOUNT_MAX = WON_MAX;

/** 이만큼 있으면 더 넣지 않는다. 동시에 넣어 넘은 것은 모두 읽는다 */
export const EXPENSES_MAX = 200;

/**
 * 쓴 돈의 분류(결정 0099). 화면과 통계는 이 차례로 보여 준다.
 * 이미 적은 코드를 읽어야 하니 지우거나 뜻을 바꾸지 않는다. 장소 카테고리와 겹치는 것은 같은 코드다.
 */
export const EXPENSE_CATEGORIES = [
  "food",
  "transport",
  "lodging",
  "ticket",
  "shopping",
  "other",
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export function isExpenseCategory(value: unknown): value is ExpenseCategory {
  return (EXPENSE_CATEGORIES as readonly unknown[]).includes(value);
}

export interface ExpenseFields {
  text: string;
  /** 통화, 금액, 환율. 원이면 환율이 1이다(결정 0094) */
  money: Money;
  /** 낸 참여자 id. 아직 여행에 있는지는 보지 않는다 */
  payer: string;
  /** 나눌 참여자 id. 겹치지 않고 코드 순서다. 한 명 이상이다 */
  sharers: readonly string[];
  /** Day 번호(1부터). 없으면 null이다. 여행 기간 안인지는 보지 않는다 */
  day: number | null;
  /** 분류. 없으면 null이다. 넣을 때 빼면 없는 것이다 */
  category?: ExpenseCategory | null;
}

export interface Expense extends ExpenseFields {
  id: string;
  /** 분류. 없거나 모르는 코드면 null이다 */
  category: ExpenseCategory | null;
  /** 원화로 바꾼 금액. 합, 몫, 정산은 이 값으로 한다 */
  won: number;
}

/** 넣는 함수가 받는 맥락이다. `newId`는 테스트에서 바꿔 끼운다 */
export interface ExpenseAddContext {
  origin: WriteOrigin;
  newId?: () => string;
}

/** 원 금액. 1부터 EXPENSE_AMOUNT_MAX까지의 정수다 */
export function isExpenseAmount(value: unknown): value is number {
  return isWon(value);
}

function isPerson(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

function isDay(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1;
}

/** 어느 기기에서나 같은 배열이 되게 겹친 사람을 빼고 코드 순서로 세운다 */
function sortedPeople(ids: readonly string[]): string[] {
  return [...new Set(ids)].sort(compareText);
}

/** 나눌 사람의 값. 틀린 사람이 하나라도 섞였으면 null이다. 몇 명이 나눌지 모르는 채로 셈하지 않는다 */
function readSharers(value: unknown): string[] | null {
  return Array.isArray(value) && value.length > 0 && value.every(isPerson)
    ? sortedPeople(value)
    : null;
}

function readItem(
  value: unknown,
): { text: string; order: string | null } | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const { text, order } = value as { text?: unknown; order?: unknown };
  if (typeof text !== "string" || text.trim() === "") {
    return null;
  }
  return { text: text.trim(), order: isOrderKey(order) ? order : null };
}

/** 한 줄을 읽는다. 글, 금액, 낸 사람, 나눌 사람 가운데 하나라도 없거나 틀리면 null이다 */
function readOne(
  doc: Y.Doc,
  id: string,
): { expense: Expense; order: string | null } | null {
  const maps = tripMaps(doc);
  const item = readItem(maps.expenseItems.get(id));
  const money = readMoney(maps.expenseAmounts.get(id));
  const payer = maps.expensePayers.get(id);
  const sharers = readSharers(maps.expenseSharers.get(id));
  const day = maps.expenseDays.get(id);
  const category = maps.expenseCategories.get(id);
  if (item === null || money === null || !isPerson(payer) || sharers === null) {
    return null;
  }
  return {
    order: item.order,
    expense: {
      id,
      text: item.text,
      money,
      won: moneyWon(money),
      payer,
      sharers,
      day: isDay(day) ? day : null,
      category: isExpenseCategory(category) ? category : null,
    },
  };
}

function readAll(doc: Y.Doc) {
  return [...tripMaps(doc).expenseItems.keys()]
    .map((id) => readOne(doc, id))
    .filter((read) => read !== null);
}

/** 쓴 돈의 목록. 적은 순서다. 순서 키가 같으면 지출 id 순서다 */
export function readExpenses(doc: Y.Doc): Expense[] {
  return readAll(doc)
    .sort(
      (a, b) =>
        compareOrder(a.order, b.order) ||
        compareText(a.expense.id, b.expense.id),
    )
    .map(({ expense }) => expense);
}

/** 쓸 값으로 바꾼다. 틀리면 던진다. 화면이 먼저 막는다 */
function checkFields(fields: Partial<ExpenseFields>): Partial<ExpenseFields> {
  const checked = { ...fields };
  if (fields.text !== undefined) {
    checked.text = fields.text.trim();
    if (checked.text === "" || checked.text.length > EXPENSE_TEXT_MAX) {
      throw new RangeError(`text: 1~${EXPENSE_TEXT_MAX}자여야 한다`);
    }
  }
  if (fields.money !== undefined) {
    // 틀린 돈은 여기서 던진다.
    moneyValue(fields.money);
    checked.money = { ...fields.money };
  }
  if (fields.payer !== undefined && !isPerson(fields.payer)) {
    throw new RangeError("payer: 비었다");
  }
  if (fields.sharers !== undefined) {
    const sharers = readSharers(fields.sharers);
    if (sharers === null) {
      throw new RangeError("sharers: 한 명 이상이어야 한다");
    }
    checked.sharers = sharers;
  }
  if (fields.day !== undefined && fields.day !== null && !isDay(fields.day)) {
    throw new RangeError("day: 1 이상의 정수여야 한다");
  }
  if (
    fields.category !== undefined &&
    fields.category !== null &&
    !isExpenseCategory(fields.category)
  ) {
    throw new RangeError("category: 모르는 분류다");
  }
  return checked;
}

/** 맨 뒤에 넣고 id를 돌려준다. 이미 `EXPENSES_MAX`개면 쓰지 않고 null이다 */
export function addExpense(
  doc: Y.Doc,
  input: ExpenseFields,
  ctx: ExpenseAddContext,
): string | null {
  const fields = checkFields(input) as ExpenseFields;
  const all = readAll(doc);
  if (all.length >= EXPENSES_MAX) {
    return null;
  }
  let last: string | null = null;
  for (const { order } of all) {
    if (order !== null && (last === null || order > last)) {
      last = order;
    }
  }
  const id = (ctx.newId ?? (() => crypto.randomUUID()))();
  const order = generateKeyBetween(last, null);
  const maps = tripMaps(doc);
  doc.transact(() => {
    maps.expenseItems.set(id, { text: fields.text, order });
    maps.expenseAmounts.set(id, moneyValue(fields.money));
    maps.expensePayers.set(id, fields.payer);
    maps.expenseSharers.set(id, fields.sharers);
    if (fields.day !== null) {
      maps.expenseDays.set(id, fields.day);
    }
    if (fields.category !== undefined && fields.category !== null) {
      maps.expenseCategories.set(id, fields.category);
    }
  }, ctx.origin);
  return id;
}

/**
 * 넘긴 칸만 한 트랜잭션에서 고친다. 지금 값과 같은 칸은 쓰지 않는다.
 * 화면은 사람이 바꾼 칸만 넘긴다. 그래야 고치는 동안 남이 바꾼 다른 칸이 남는다. 없는 줄이면 false다
 */
export function updateExpense(
  doc: Y.Doc,
  id: string,
  changes: Partial<ExpenseFields>,
  origin: WriteOrigin,
): boolean {
  const next = checkFields(changes);
  const now = readOne(doc, id);
  if (now === null) {
    return false;
  }
  const maps = tripMaps(doc);
  const { expense, order } = now;
  doc.transact(() => {
    if (next.text !== undefined && next.text !== expense.text) {
      maps.expenseItems.set(id, {
        text: next.text,
        ...(order === null ? {} : { order }),
      });
    }
    // 통화, 금액, 환율은 한 값이라 하나만 바꿔도 셋을 함께 쓴다.
    if (next.money !== undefined && !sameMoney(next.money, expense.money)) {
      maps.expenseAmounts.set(id, moneyValue(next.money));
    }
    if (next.payer !== undefined && next.payer !== expense.payer) {
      maps.expensePayers.set(id, next.payer);
    }
    if (
      next.sharers !== undefined &&
      !samePeople(next.sharers, expense.sharers)
    ) {
      maps.expenseSharers.set(id, next.sharers);
    }
    if (next.day !== undefined && next.day !== expense.day) {
      if (next.day === null) {
        maps.expenseDays.delete(id);
      } else {
        maps.expenseDays.set(id, next.day);
      }
    }
    // 읽은 분류와 같으면 쓰지 않는다. 다음 판의 화면이 쓴 모르는 코드는 사람이 분류를 고르지 않으면 남는다.
    if (next.category !== undefined && next.category !== expense.category) {
      if (next.category === null) {
        maps.expenseCategories.delete(id);
      } else {
        maps.expenseCategories.set(id, next.category);
      }
    }
  }, origin);
  return true;
}

/** 같은 사람들인지. 순서는 보지 않는다 */
export function samePeople(
  a: readonly string[],
  b: readonly string[],
): boolean {
  const left = sortedPeople(a);
  const right = sortedPeople(b);
  return left.length === right.length && left.every((id, i) => id === right[i]);
}

function expenseMaps(doc: Y.Doc): Y.Map<unknown>[] {
  const maps = tripMaps(doc);
  return [
    maps.expenseItems,
    maps.expenseAmounts,
    maps.expensePayers,
    maps.expenseSharers,
    maps.expenseDays,
    maps.expenseCategories,
  ];
}

/** 한 줄의 모든 칸을 한 트랜잭션에서 지운다. 없는 줄이면 아무것도 쓰지 않고 false다 */
export function deleteExpense(
  doc: Y.Doc,
  id: string,
  origin: WriteOrigin,
): boolean {
  if (readOne(doc, id) === null) {
    return false;
  }
  doc.transact(() => {
    for (const map of expenseMaps(doc)) {
      map.delete(id);
    }
  }, origin);
  return true;
}

/** 가계부가 바뀌면 부른다. 한 트랜잭션에서 여러 맵이 바뀌면 맵마다 부른다. 끄는 함수를 돌려준다 */
export function observeExpenses(doc: Y.Doc, listener: () => void): () => void {
  const maps = expenseMaps(doc);
  const handler = () => listener();
  for (const map of maps) {
    map.observe(handler);
  }
  return () => {
    for (const map of maps) {
      map.unobserve(handler);
    }
  };
}
