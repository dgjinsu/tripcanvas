import { describe, expect, it } from "vitest";
import { DAY_COLORS, dayColor } from "./dayColors";

describe("dayColor", () => {
  it("Day 1~3은 시안의 색이다", () => {
    expect([1, 2, 3].map(dayColor)).toEqual(["#2563EB", "#C2410C", "#7048E8"]);
  });

  it("색이 모자라면 처음부터 다시 쓴다", () => {
    expect(dayColor(DAY_COLORS.length + 1)).toBe("#2563EB");
  });
});
