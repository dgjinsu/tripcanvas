import { describe, expect, it } from "vitest";
import { formatWon, parseWon } from "./price";

describe("가격 글", () => {
  it("만 원 단위로 쓴다", () => {
    expect(formatWon(140_000)).toBe("14만 원");
    expect(formatWon(145_000)).toBe("14만 5,000원");
    expect(formatWon(9_000)).toBe("9,000원");
    expect(formatWon(0)).toBe("0원");
    expect(formatWon(12_340_000)).toBe("1,234만 원");
  });

  it("사람이 적은 여러 꼴을 원으로 읽는다", () => {
    expect(parseWon("140000")).toBe(140_000);
    expect(parseWon("140,000원")).toBe(140_000);
    expect(parseWon("14만")).toBe(140_000);
    expect(parseWon("14만 원")).toBe(140_000);
    expect(parseWon("14.5만")).toBe(145_000);
    expect(parseWon("14만 5000원")).toBe(145_000);
    expect(parseWon("0")).toBe(0);
  });

  it("빈 글은 지우기, 읽을 수 없거나 범위 밖이면 undefined다", () => {
    expect(parseWon("  ")).toBeNull();
    expect(parseWon("싸요")).toBeUndefined();
    expect(parseWon("-5")).toBeUndefined();
    expect(parseWon("1.5")).toBeUndefined();
    expect(parseWon("14만 20000")).toBeUndefined();
    expect(parseWon("999999999")).toBeUndefined();
  });
});
