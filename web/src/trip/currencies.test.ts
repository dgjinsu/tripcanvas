import { describe, expect, it } from "vitest";
import { isCurrencyCode, KRW } from "../collab/money";
import { DOMESTIC, otherCountries, POPULAR_COUNTRIES } from "./countries";
import {
  countryCurrency,
  currencyName,
  currencyOptions,
  rateUnit,
} from "./currencies";

describe("나라의 통화", () => {
  it("국내는 원, 자주 가는 나라는 그 나라 통화다", () => {
    expect(countryCurrency(DOMESTIC)).toBe(KRW);
    expect(countryCurrency("JP")).toBe("JPY");
    expect(countryCurrency("VN")).toBe("VND");
    expect(countryCurrency("TW")).toBe("TWD");
    expect(countryCurrency("FR")).toBe("EUR");
    expect(countryCurrency("GU")).toBe("USD");
    expect(countryCurrency("ZZ")).toBe(KRW);
  });

  it("고를 수 있는 나라는 모두 통화가 있다", () => {
    const codes = [
      ...POPULAR_COUNTRIES.map((c) => c.code),
      ...otherCountries().map((c) => c.code),
    ];
    const missing = codes.filter((code) => countryCurrency(code) === KRW);
    expect(missing).toEqual([]);
    expect(codes.map(countryCurrency).every(isCurrencyCode)).toBe(true);
  });

  it("엔, 동, 루피아만 100단위로 적는다", () => {
    expect(["JPY", "VND", "IDR", "USD", "THB"].map(rateUnit)).toEqual([
      100, 100, 100, 1, 1,
    ]);
  });
});

describe("통화 고르기", () => {
  it("여행의 통화, 원, 자주 가는 나라의 통화 순서다. 겹치지 않는다", () => {
    const options = currencyOptions("JPY");
    const codes = options.map((o) => o.code);
    expect(codes.slice(0, 4)).toEqual(["JPY", KRW, "VND", "THB"]);
    expect(new Set(codes).size).toBe(codes.length);
    expect(options[0]?.label).toBe(`JPY · ${currencyName("JPY")}`);
  });

  it("이미 적은 줄의 통화는 목록에 없어도 넣는다", () => {
    expect(currencyOptions(KRW, ["XAU"]).map((o) => o.code)).toContain("XAU");
  });

  it("브라우저가 모르는 새 통화도 한국어 이름이 있다", () => {
    expect(currencyName("JPY")).toBe("일본 엔화");
    expect(currencyName("SLE")).not.toBe("SLE");
    expect(currencyName("XCG")).not.toBe("XCG");
    expect(currencyName("ZWG")).not.toBe("ZWG");
  });
});
