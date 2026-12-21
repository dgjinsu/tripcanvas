// 가계부의 돈을 읽고 쓰는 글(결정 0094). React와 Yjs를 가져오지 않는다.
// 셈(원화 값)은 collab/money.ts가 한다. 여기 있는 소수 자리는 보이는 글과 적는 칸에만 쓴다.
import {
  AMOUNT_DECIMALS_MAX,
  decimalOf,
  isRate,
  KRW,
  type Money,
} from "../collab/money";

const digitsCache = new Map<string, number>();

/**
 * 브라우저가 아는 그 통화의 소수 자리(달러 2, 엔 0). 원은 0이다. 3을 넘지 않는다.
 * 브라우저마다 다를 수 있어서 저장한 값의 뜻에는 쓰지 않는다.
 */
export function currencyDigits(code: string): number {
  if (code === KRW) {
    return 0;
  }
  let digits = digitsCache.get(code);
  if (digits === undefined) {
    try {
      digits = Math.min(
        new Intl.NumberFormat("ko-KR", {
          style: "currency",
          currency: code,
        }).resolvedOptions().maximumFractionDigits ?? 2,
        AMOUNT_DECIMALS_MAX,
      );
    } catch {
      digits = 2;
    }
    digitsCache.set(code, digits);
  }
  return digits;
}

/** 원 금액. 보낼 돈이라 "1만 2,000원"처럼 줄이지 않는다 */
export function wonText(won: number): string {
  return `${won.toLocaleString("ko-KR")}원`;
}

/** 0 이상의 10진 글(`"12.50"`)에서 끝의 0을 지운 소수 자리 수 */
function placesOf(text: string): number {
  const fraction = text.split(".")[1] ?? "";
  return fraction.replace(/0+$/, "").length;
}

/**
 * 큰 단위 금액을 통화 기호와 함께 쉼표를 넣어 다 적는다(`JP¥4,800`, `US$12.50`). 원은 `12,000원`이다.
 * 소수는 0이 아닐 때만, 그 통화의 자리까지 적는다. 금액은 10진 글로도 받는다. 합이 커도 정확하다.
 */
export function moneyText(currency: string, amount: number | string): string {
  const text = typeof amount === "number" ? String(amount) : amount;
  if (currency === KRW) {
    return wonText(Number(text));
  }
  const places = placesOf(text);
  const digits = places === 0 ? 0 : Math.max(places, currencyDigits(currency));
  try {
    return new Intl.NumberFormat("ko-KR", {
      style: "currency",
      currency,
      currencyDisplay: "symbol",
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(text as Intl.StringNumericLiteral);
  } catch {
    return `${currency} ${text}`;
  }
}

export function formatMoney(money: Pick<Money, "currency" | "amount">): string {
  return moneyText(money.currency, money.amount);
}

/** 정수 부분에 쉼표를 넣는다 */
function grouped(whole: string): string {
  return whole.replace(/\B(?=(\d{3})+$)/g, ",");
}

/**
 * 원이 아닌 통화의 금액 글을 큰 단위 수로 바꾼다. 쉼표와 공백은 무시한다.
 * 빈 글은 null, 숫자가 아니면 "format", 그 통화보다 소수 자리가 많으면 "decimals"다.
 * 범위(원화로 1억 원까지)는 보지 않는다. 부른 쪽이 `isMoney`로 본다.
 */
export function parseForeignAmount(
  text: string,
  currency: string,
): number | null | "format" | "decimals" {
  const cleaned = text.replace(/[\s,]/g, "");
  if (cleaned === "") {
    return null;
  }
  const match = /^(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) {
    return "format";
  }
  if ((match[2] ?? "").length > currencyDigits(currency)) {
    return "decimals";
  }
  return Number(cleaned);
}

/** 고칠 때 칸에 넣을 금액 글. 쉼표를 넣고, 소수가 있으면 그 통화의 자리까지 채운다 */
export function amountInputText(
  money: Pick<Money, "currency" | "amount">,
): string {
  const parts = decimalOf(money.amount);
  if (parts === null) {
    return String(money.amount);
  }
  const [whole, fraction = ""] = String(money.amount).split(".");
  if (fraction === "") {
    return grouped(whole!);
  }
  const digits = Math.max(fraction.length, currencyDigits(money.currency));
  return `${grouped(whole!)}.${fraction.padEnd(digits, "0")}`;
}

/** `digits ÷ 10^scale`의 10진 글. 끝의 0은 그대로 둔다 */
function decimalText(digits: bigint, scale: number): string {
  const text = digits.toString().padStart(scale + 1, "0");
  return scale === 0 ? text : `${text.slice(0, -scale)}.${text.slice(-scale)}`;
}

/** 끝의 0과 소수점을 지운다 */
function trimmed(text: string): string {
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
}

/**
 * 환율 칸의 글(적는 단위마다 원)을 1단위 값으로 바꾼다. 쉼표와 공백은 무시한다.
 * 빈 글은 null, 숫자가 아니거나 범위 밖이면 undefined다. 100단위는 소수점을 옮겨 정확히 나눈다.
 */
export function parseRate(
  text: string,
  unit: 1 | 100,
): number | null | undefined {
  const cleaned = text.replace(/[\s,]/g, "");
  if (cleaned === "") {
    return null;
  }
  const match = /^(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) {
    return undefined;
  }
  const fraction = match[2] ?? "";
  const scale = fraction.length + (unit === 100 ? 2 : 0);
  const rate = Number(decimalText(BigInt(match[1]! + fraction), scale));
  return isRate(rate) ? rate : undefined;
}

/** 1단위 환율을 적는 단위의 글로 바꾼다. 8.3145를 100단위로 쓰면 `831.45`다 */
export function rateText(rate: number, unit: 1 | 100): string {
  const parts = decimalOf(rate);
  if (parts === null) {
    return String(rate);
  }
  const shift = unit === 100 ? 2 : 0;
  const scale = Math.max(parts.scale - shift, 0);
  const digits = parts.digits * 10n ** BigInt(Math.max(shift - parts.scale, 0));
  const [whole, fraction] = trimmed(decimalText(digits, scale)).split(".");
  return fraction === undefined
    ? grouped(whole!)
    : `${grouped(whole!)}.${fraction}`;
}

/** `JP¥100 =`처럼 환율 칸 앞에 적는 글 */
export function rateUnitText(currency: string, unit: 1 | 100): string {
  return `${moneyText(currency, unit)} =`;
}

/**
 * 큰 단위 금액을 `people`명이 나눌 때 한 사람의 몫. 그 통화의 가장 작은 단위로 나눈다.
 * 나누어떨어지면 `[몫]`, 아니면 `[작은 몫, 큰 몫]`이다. 남는 단위는 한 사람이 하나씩 더 맡는다.
 */
export function shareTexts(
  money: Pick<Money, "currency" | "amount">,
  people: number,
): string[] {
  const parts = decimalOf(money.amount);
  if (parts === null || people < 1) {
    return [];
  }
  const scale = Math.max(parts.scale, currencyDigits(money.currency));
  const units = parts.digits * 10n ** BigInt(scale - parts.scale);
  const each = units / BigInt(people);
  const text = (value: bigint) =>
    moneyText(money.currency, decimalText(value, scale));
  return units % BigInt(people) === 0n
    ? [text(each)]
    : [text(each), text(each + 1n)];
}

/**
 * 통화마다 금액의 합. 처음 나온 순서다. 소수 3자리까지 정확히 더해 10진 글로 돌려준다.
 */
export function totalsByCurrency(
  moneys: readonly Pick<Money, "currency" | "amount">[],
): { currency: string; amount: string }[] {
  const sums = new Map<string, bigint>();
  for (const { currency, amount } of moneys) {
    const parts = decimalOf(amount);
    if (parts === null) {
      continue;
    }
    const scaled =
      parts.digits * 10n ** BigInt(AMOUNT_DECIMALS_MAX - parts.scale);
    sums.set(currency, (sums.get(currency) ?? 0n) + scaled);
  }
  return [...sums].map(([currency, sum]) => ({
    currency,
    amount: trimmed(decimalText(sum, AMOUNT_DECIMALS_MAX)),
  }));
}

/** `2026-12-21` → `12월 21일` */
export function rateDateText(date: string): string {
  const match = /^\d{4}-(\d{2})-(\d{2})$/.exec(date);
  return match ? `${Number(match[1])}월 ${Number(match[2])}일` : date;
}
