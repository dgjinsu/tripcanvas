import { describe, expect, it } from "vitest";
import { koreanDate, readSiteInfo } from "./siteInfo";

describe("readSiteInfo", () => {
  it("값이 없으면 모두 null이다", () => {
    expect(readSiteInfo({})).toEqual({
      operator: null,
      email: null,
      hosting: null,
    });
  });

  it("앞뒤 공백을 지우고, 빈 값은 null로 본다", () => {
    expect(
      readSiteInfo({
        VITE_OPERATOR_NAME: "  김여행 ",
        VITE_CONTACT_EMAIL: " hello@example.com ",
        VITE_HOSTING_PROVIDER: "   ",
      }),
    ).toEqual({
      operator: "김여행",
      email: "hello@example.com",
      hosting: null,
    });
  });

  it("메일 모양이 아니면 null이다", () => {
    for (const value of [
      "hello",
      "hello@example",
      "a b@example.com",
      "hello@example.com?subject=x",
      "<hello@example.com>",
      "hello@exa/mple.com",
    ]) {
      expect(readSiteInfo({ VITE_CONTACT_EMAIL: value }).email).toBeNull();
    }
  });

  it("100자를 넘는 값과 글이 아닌 값은 null이다", () => {
    expect(
      readSiteInfo({
        VITE_OPERATOR_NAME: "가".repeat(101),
        VITE_HOSTING_PROVIDER: 3,
      }),
    ).toEqual({ operator: null, email: null, hosting: null });
  });
});

describe("koreanDate", () => {
  it("시행일을 한국어 날짜로 쓴다", () => {
    expect(koreanDate("2026-12-21")).toBe("2026년 12월 21일");
    expect(koreanDate("2027-01-05")).toBe("2027년 1월 5일");
  });
});
