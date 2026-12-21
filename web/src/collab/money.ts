// 가계부 한 줄의 돈(결정 0094). Yjs와 React를 가져오지 않는 순수 함수다.
//
// `expenseAmounts`의 값은 두 꼴이다.
// - 원: 금액(원). 1부터 WON_MAX까지의 정수다. 이 결정 전의 화면도 이 꼴만 읽는다.
// - 원이 아닌 통화: `{ currency, amount, rate }` 한 값. 셋이 함께 맞아야 뜻이 있어서 나누지 않는다.
//
// 금액은 그 통화의 큰 단위로 센다(12.5는 12.50달러). 소수 자리 표에 기대지 않아 값이 스스로 뜻을 말한다.
// 원화로 바꾸는 셈은 부동소수점 곱이 아니라 문자열 자리로 정확히 한다. 어느 기기에서나 같은 원이 나온다.

/** 원의 통화 코드. 원은 늘 정수로 쓴다 */
export const KRW = "KRW";

/** 한 줄에 적을 수 있는 가장 큰 금액(원). 원이 아닌 통화는 원화로 바꾼 값이 이만큼까지다 */
export const WON_MAX = 100_000_000;

/** 원이 아닌 통화의 금액은 큰 단위로 이만큼까지다. 소수 3자리를 더해도 숫자가 정확히 남는다 */
export const FOREIGN_AMOUNT_MAX = 10_000_000_000;

/** 원이 아닌 통화의 금액은 소수점 아래 이 자리까지다 */
export const AMOUNT_DECIMALS_MAX = 3;

/** 1단위가 몇 원인지의 범위. 이 범위에서는 숫자를 글로 바꿔도 지수 표기가 나오지 않는다 */
export const RATE_MIN = 0.000001;
export const RATE_MAX = 100_000;

export interface Money {
  /** ISO 4217 세 글자. 원은 "KRW"다 */
  currency: string;
  /** 그 통화의 큰 단위로 센 금액. 원은 정수다 */
  amount: number;
  /** 1단위가 몇 원인지. 원은 1이다 */
  rate: number;
}

/** 문서에 쓰는 값. 원은 정수, 다른 통화는 세 값을 묶은 하나다 */
export type MoneyValue =
  number | { currency: string; amount: number; rate: number };

export function isCurrencyCode(value: unknown): value is string {
  return typeof value === "string" && /^[A-Z]{3}$/.test(value);
}

/** 원 금액. 1부터 WON_MAX까지의 정수다 */
export function isWon(value: unknown): value is number {
  return (
    Number.isInteger(value) &&
    (value as number) >= 1 &&
    (value as number) <= WON_MAX
  );
}

/** 숫자를 `정수 ÷ 10^자리`로 나눈다. 지수 표기로 적히는 수, 음수, NaN은 null이다 */
export function decimalOf(
  value: number,
): { digits: bigint; scale: number } | null {
  if (!Number.isFinite(value) || value < 0) {
    return null;
  }
  const text = String(value);
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!match) {
    return null;
  }
  const fraction = match[2] ?? "";
  return { digits: BigInt(match[1]! + fraction), scale: fraction.length };
}

/** 소수점 아래 자리 수. 지수 표기로 적히는 수는 null이다 */
export function decimalPlaces(value: number): number | null {
  return decimalOf(value)?.scale ?? null;
}

function isForeignAmount(value: unknown): value is number {
  if (typeof value !== "number" || !(value > 0) || value > FOREIGN_AMOUNT_MAX) {
    return false;
  }
  const places = decimalPlaces(value);
  return places !== null && places <= AMOUNT_DECIMALS_MAX;
}

export function isRate(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= RATE_MIN &&
    value <= RATE_MAX
  );
}

/**
 * 금액 × 환율을 원 단위에서 반올림한다. 0.5원은 올린다.
 * 두 수를 글로 적힌 그대로의 정수와 자리로 나눠 곱해서 정확하다. 둘 다 0 이상이어야 한다.
 */
export function wonOf(amount: number, rate: number): number {
  const a = decimalOf(amount);
  const r = decimalOf(rate);
  if (a === null || r === null) {
    throw new RangeError("amount, rate: 지수 표기 없는 0 이상의 수여야 한다");
  }
  const unit = 10n ** BigInt(a.scale + r.scale);
  return Number((2n * a.digits * r.digits + unit) / (2n * unit));
}

/** 원화로 바꾼 값. 원은 금액 그대로다 */
export function moneyWon(money: Money): number {
  return money.currency === KRW
    ? money.amount
    : wonOf(money.amount, money.rate);
}

/** 쓸 수 있는 돈인지. 원이 아닌 통화는 원화로 바꾼 값도 1원부터 WON_MAX까지여야 한다 */
export function isMoney(money: Money): boolean {
  if (money.currency === KRW) {
    return isWon(money.amount) && money.rate === 1;
  }
  return (
    isCurrencyCode(money.currency) &&
    isForeignAmount(money.amount) &&
    isRate(money.rate) &&
    isWon(wonOf(money.amount, money.rate))
  );
}

/** 문서의 값을 읽는다. 두 꼴이 아니거나 범위 밖이면 null이다. 정수인 옛 값은 원이다 */
export function readMoney(value: unknown): Money | null {
  if (typeof value === "number") {
    return isWon(value) ? { currency: KRW, amount: value, rate: 1 } : null;
  }
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const { currency, amount, rate } = value as Record<string, unknown>;
  // 원은 정수로만 쓴다. 묶은 꼴의 원은 이 결정 전의 화면이 읽지 못한다.
  if (currency === KRW || !isCurrencyCode(currency)) {
    return null;
  }
  if (typeof amount !== "number" || typeof rate !== "number") {
    return null;
  }
  const money = { currency, amount, rate };
  return isMoney(money) ? money : null;
}

/** 문서에 쓸 값. 틀리면 던진다. 화면이 먼저 막는다 */
export function moneyValue(money: Money): MoneyValue {
  if (!isMoney(money)) {
    throw new RangeError(
      `money: 원은 1~${WON_MAX}의 정수, 다른 통화는 원화로 1~${WON_MAX}원이어야 한다`,
    );
  }
  return money.currency === KRW
    ? money.amount
    : { currency: money.currency, amount: money.amount, rate: money.rate };
}

export function sameMoney(a: Money, b: Money): boolean {
  return (
    a.currency === b.currency && a.amount === b.amount && a.rate === b.rate
  );
}

/** 원 금액의 돈 */
export function won(amount: number): Money {
  return { currency: KRW, amount, rate: 1 };
}
