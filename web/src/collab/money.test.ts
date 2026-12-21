import { describe, expect, it } from "vitest";
import {
  decimalOf,
  FOREIGN_AMOUNT_MAX,
  isMoney,
  KRW,
  moneyValue,
  moneyWon,
  RATE_MAX,
  RATE_MIN,
  readMoney,
  sameMoney,
  WON_MAX,
  won,
  wonOf,
  type Money,
} from "./money";

const yen: Money = { currency: "JPY", amount: 4_800, rate: 8.3145 };

describe("원화로 바꾸기", () => {
  it.each([
    [4_800, 8.3145, 39_910], // 39,909.6
    [12.5, 1_344.13, 16_802], // 16,801.625
    [150_000, 0.051575, 7_736], // 7,736.25
    [1, 1, 1],
  ])("%s × %s는 %s원이다", (amount, rate, expected) => {
    expect(wonOf(amount, rate)).toBe(expected);
  });

  it("0.5원은 올린다. 부동소수점 곱처럼 아래로 어긋나지 않는다", () => {
    // 0.145 × 100은 부동소수점으로 14.499999999999998이다.
    expect(0.145 * 100).toBeLessThan(14.5);
    expect(wonOf(0.145, 100)).toBe(15);
    expect(wonOf(2.5, 1)).toBe(3);
    expect(wonOf(2.499, 1)).toBe(2);
  });

  it("큰 값도 정확하다", () => {
    expect(wonOf(9_999_999_999.999, 0.01)).toBe(100_000_000);
    // 5,334,716.422938119
    expect(wonOf(1_234.567, 4_321.123457)).toBe(5_334_716);
  });

  it("지수 표기로 적히는 수와 음수는 셈하지 않는다", () => {
    expect(decimalOf(1e-7)).toBeNull();
    expect(decimalOf(1e21)).toBeNull();
    expect(decimalOf(-1)).toBeNull();
    expect(decimalOf(Number.NaN)).toBeNull();
    expect(decimalOf(RATE_MIN)).toEqual({ digits: 1n, scale: 6 });
    expect(() => wonOf(1e-7, 1)).toThrow(RangeError);
  });

  it("원은 금액 그대로다", () => {
    expect(moneyWon(won(12_000))).toBe(12_000);
    expect(moneyWon(yen)).toBe(39_910);
  });
});

describe("돈 읽기", () => {
  it("정수는 원이고, 묶은 값은 그 통화다", () => {
    expect(readMoney(30_000)).toEqual(won(30_000));
    expect(readMoney({ ...yen })).toEqual(yen);
  });

  it.each<[string, unknown]>([
    ["0원", 0],
    ["1억 원 넘음", WON_MAX + 1],
    ["소수 원", 1.5],
    ["글", "30000"],
    ["null", null],
    ["묶은 원", { currency: KRW, amount: 1_000, rate: 1 }],
    ["소문자 통화", { ...yen, currency: "jpy" }],
    ["네 글자 통화", { ...yen, currency: "JPYY" }],
    ["글 금액", { ...yen, amount: "4800" }],
    ["0 금액", { ...yen, amount: 0 }],
    ["소수 4자리 금액", { ...yen, amount: 1.2345 }],
    [
      "너무 큰 금액",
      { ...yen, amount: FOREIGN_AMOUNT_MAX * 10, rate: 0.000001 },
    ],
    ["환율 없음", { currency: "JPY", amount: 4_800 }],
    ["작은 환율", { ...yen, rate: RATE_MIN / 2 }],
    ["큰 환율", { ...yen, rate: RATE_MAX * 2 }],
    ["원화로 1억 원 넘음", { ...yen, amount: 100_000_000 }],
    ["원화로 1원 안 됨", { currency: "VND", amount: 5, rate: 0.05 }],
  ])("%s은 읽지 않는다", (_name, value) => {
    expect(readMoney(value)).toBeNull();
  });

  it("읽은 값과 쓸 값이 같은 꼴이다", () => {
    expect(moneyValue(won(5_000))).toBe(5_000);
    expect(moneyValue(yen)).toEqual(yen);
    expect(readMoney(moneyValue(yen))).toEqual(yen);
    expect(() => moneyValue({ ...won(5_000), rate: 2 })).toThrow(RangeError);
    expect(isMoney({ currency: "USD", amount: 0.001, rate: 1_500 })).toBe(true);
  });

  it("같은 돈인지 세 값을 모두 본다", () => {
    expect(sameMoney(yen, { ...yen })).toBe(true);
    expect(sameMoney(yen, { ...yen, rate: 8.3 })).toBe(false);
    expect(sameMoney(yen, { ...yen, currency: "CNY" })).toBe(false);
  });
});
