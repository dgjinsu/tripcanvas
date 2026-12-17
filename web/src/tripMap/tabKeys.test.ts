import { describe, expect, it } from "vitest";
import {
  ALL_TAB,
  CANDIDATES_TAB,
  nextTabIndex,
  shownTab,
  tripTabNumbers,
} from "./tabKeys";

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

describe("여행 카드의 탭", () => {
  const days = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ number: i + 1 }));

  it("전체, Day, 후보 차례다. 하루짜리 여행에는 전체가 없다", () => {
    expect(tripTabNumbers(days(2))).toEqual([ALL_TAB, 1, 2, CANDIDATES_TAB]);
    expect(tripTabNumbers(days(1))).toEqual([1, CANDIDATES_TAB]);
  });

  it("고른 Day가 없어지면 마지막 Day를 보여 준다", () => {
    expect(shownTab(days(2), 3)).toBe(2);
    expect(shownTab(days(2), ALL_TAB)).toBe(ALL_TAB);
    expect(shownTab(days(1), ALL_TAB)).toBe(1);
    expect(shownTab(days(2), CANDIDATES_TAB)).toBe(CANDIDATES_TAB);
  });
});
