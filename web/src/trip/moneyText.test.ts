import { describe, expect, it } from "vitest";
import {
  amountInputText,
  currencyDigits,
  moneyText,
  parseForeignAmount,
  parseRate,
  rateDateText,
  rateText,
  rateUnitText,
  shareTexts,
  totalsByCurrency,
} from "./moneyText";

describe("금액 글", () => {
  it("통화 기호와 쉼표를 넣어 다 적는다. 원은 원으로 적는다", () => {
    expect(moneyText("KRW", 12_000)).toBe("12,000원");
    expect(moneyText("JPY", 4_800)).toBe("JP¥4,800");
    expect(moneyText("USD", 12.5)).toBe("US$12.50");
    expect(moneyText("USD", 12)).toBe("US$12");
    expect(moneyText("EUR", "1234567.5")).toBe("€1,234,567.50");
    // 코드로 적는 통화는 숫자 앞에 줄바꿈 없는 공백이 들어간다.
    expect(moneyText("KWD", 1.25)).toBe("KWD\u00a01.250");
  });

  it("브라우저가 아는 소수 자리를 쓴다. 3자리를 넘지 않는다", () => {
    expect(currencyDigits("KRW")).toBe(0);
    expect(currencyDigits("JPY")).toBe(0);
    expect(currencyDigits("USD")).toBe(2);
    expect(currencyDigits("KWD")).toBe(3);
  });

  it("고칠 때 칸에는 쉼표를 넣고 소수 자리를 채운다", () => {
    expect(amountInputText({ currency: "USD", amount: 1234.5 })).toBe(
      "1,234.50",
    );
    expect(amountInputText({ currency: "JPY", amount: 48_000 })).toBe("48,000");
  });
});

describe("금액 칸 읽기", () => {
  it.each<[string, string, ReturnType<typeof parseForeignAmount>]>([
    ["12.50", "USD", 12.5],
    ["1,234", "JPY", 1_234],
    [" ", "USD", null],
    ["12.505", "USD", "decimals"],
    ["12.5", "JPY", "decimals"],
    ["-3", "USD", "format"],
    ["1e3", "USD", "format"],
    ["12달러", "USD", "format"],
  ])("%s (%s) → %s", (text, currency, expected) => {
    expect(parseForeignAmount(text, currency)).toBe(expected);
  });
});

describe("환율 칸", () => {
  it.each<[string, 1 | 100, number | null | undefined]>([
    ["831.45", 100, 8.3145],
    ["5.1575", 100, 0.051575],
    ["1,344.13", 1, 1_344.13],
    ["5", 100, 0.05],
    ["", 1, null],
    ["약 9", 100, undefined],
    ["0", 1, undefined],
    ["200,000", 1, undefined],
  ])("%s (%s단위) → %s", (text, unit, expected) => {
    expect(parseRate(text, unit)).toBe(expected);
  });

  it("1단위 값을 적는 단위의 글로 되돌린다", () => {
    expect(rateText(8.3145, 100)).toBe("831.45");
    expect(rateText(0.051575, 100)).toBe("5.1575");
    expect(rateText(9, 100)).toBe("900");
    expect(rateText(9.3, 100)).toBe("930");
    expect(rateText(1_344.13, 1)).toBe("1,344.13");
    for (const [rate, unit] of [
      [8.3145, 100],
      [0.051575, 100],
      [1_344.13, 1],
      [9.351199999999999, 100],
    ] as const) {
      expect(parseRate(rateText(rate, unit), unit)).toBe(rate);
    }
  });

  it("환율 칸 앞의 단위와 날짜를 적는다", () => {
    expect(rateUnitText("JPY", 100)).toBe("JP¥100 =");
    expect(rateUnitText("USD", 1)).toBe("US$1 =");
    expect(rateDateText("2026-12-21")).toBe("12월 21일");
  });
});

describe("나누기와 합", () => {
  it("그 통화의 가장 작은 단위로 나누고, 남는 단위는 하나씩 더 맡는다", () => {
    expect(shareTexts({ currency: "USD", amount: 10 }, 3)).toEqual([
      "US$3.33",
      "US$3.34",
    ]);
    expect(shareTexts({ currency: "JPY", amount: 1_000 }, 3)).toEqual([
      "JP¥333",
      "JP¥334",
    ]);
    expect(shareTexts({ currency: "USD", amount: 0.001 }, 2)).toEqual([
      "US$0",
      "US$0.001",
    ]);
  });

  it("통화마다 정확히 더한다", () => {
    expect(
      totalsByCurrency([
        { currency: "USD", amount: 0.1 },
        { currency: "JPY", amount: 100 },
        { currency: "USD", amount: 0.2 },
      ]),
    ).toEqual([
      { currency: "USD", amount: "0.3" },
      { currency: "JPY", amount: "100" },
    ]);
  });
});
