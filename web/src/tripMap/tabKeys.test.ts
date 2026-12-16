import { describe, expect, it } from "vitest";
import { nextTabIndex } from "./tabKeys";

describe("탭 목록의 키", () => {
  it("좌우 화살표는 한 칸씩 옮기고 끝에서 돈다", () => {
    expect(nextTabIndex("ArrowRight", 0, 4)).toBe(1);
    expect(nextTabIndex("ArrowRight", 3, 4)).toBe(0);
    expect(nextTabIndex("ArrowLeft", 0, 4)).toBe(3);
  });

  it("Home과 End는 양 끝으로 간다", () => {
    expect(nextTabIndex("Home", 2, 4)).toBe(0);
    expect(nextTabIndex("End", 1, 4)).toBe(3);
  });

  it("다른 키는 건드리지 않는다", () => {
    expect(nextTabIndex("ArrowDown", 1, 4)).toBeNull();
    expect(nextTabIndex("Enter", 1, 4)).toBeNull();
  });
});
