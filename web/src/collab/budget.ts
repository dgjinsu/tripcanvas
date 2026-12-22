import type * as Y from "yjs";
import { tripMaps, type WriteOrigin } from "./tripDoc";

// 가계부 예산(결정 0099). 여행에 하나다. `ledger` 맵의 `budget` 키에 `{ amount, per }` 한 값으로 쓴다.
//
// - `amount`: 원 정수. 1부터 BUDGET_MAX까지다. 원화로만 둔다. 쓴 돈은 줄마다 원화로 바꾼 값으로 견준다.
// - `per`: "trip"(여행 전체)이면 쓴 돈의 합과, "person"(한 사람당)이면 사람마다의 몫과 견준다.
//
// 금액과 기준은 함께 맞아야 뜻이 있어서 한 값이다. 따로 두면 동시에 고친 두 사람의 값이 섞여
// "한 사람당 120만 원"처럼 아무도 적지 않은 예산이 남는다. 남은 돈과 넘은 돈은 쓰지 않고 계산한다.

/** 가장 큰 예산(원) */
export const BUDGET_MAX = 1_000_000_000;

/** 예산을 무엇과 견주나 */
export type BudgetPer = "trip" | "person";

export interface Budget {
  /** 원 */
  amount: number;
  per: BudgetPer;
}

const BUDGET_KEY = "budget";

export function isBudgetAmount(value: unknown): value is number {
  return (
    Number.isInteger(value) &&
    (value as number) >= 1 &&
    (value as number) <= BUDGET_MAX
  );
}

function isPer(value: unknown): value is BudgetPer {
  return value === "trip" || value === "person";
}

/** 문서의 값을 예산으로 읽는다. 꼴이 틀리면 null이다 */
function toBudget(value: unknown): Budget | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const { amount, per } = value as { amount?: unknown; per?: unknown };
  return isBudgetAmount(amount) && isPer(per) ? { amount, per } : null;
}

/** 예산. 없거나 틀린 값이면 null이다. 틀린 값도 문서는 고치지 않는다 */
export function readBudget(doc: Y.Doc): Budget | null {
  return toBudget(tripMaps(doc).ledger.get(BUDGET_KEY));
}

export function sameBudget(a: Budget | null, b: Budget | null): boolean {
  return a === null || b === null
    ? a === b
    : a.amount === b.amount && a.per === b.per;
}

/**
 * 예산을 통째로 쓴다. null이면 지운다. 지금 읽히는 값과 같으면 쓰지 않고 false다.
 * 틀린 값은 던진다. 화면이 먼저 막는다.
 */
export function setBudget(
  doc: Y.Doc,
  budget: Budget | null,
  origin: WriteOrigin,
): boolean {
  if (budget !== null && toBudget(budget) === null) {
    throw new RangeError(
      `budget: 1~${BUDGET_MAX}원과 trip이나 person이어야 한다`,
    );
  }
  if (sameBudget(readBudget(doc), budget)) {
    return false;
  }
  const { ledger } = tripMaps(doc);
  doc.transact(() => {
    if (budget === null) {
      ledger.delete(BUDGET_KEY);
    } else {
      ledger.set(BUDGET_KEY, { amount: budget.amount, per: budget.per });
    }
  }, origin);
  return true;
}

/** 예산이 바뀌면 부른다. 끄는 함수를 돌려준다 */
export function observeBudget(doc: Y.Doc, listener: () => void): () => void {
  const { ledger } = tripMaps(doc);
  const handler = () => listener();
  ledger.observe(handler);
  return () => ledger.unobserve(handler);
}
