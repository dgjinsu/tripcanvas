import { describe, expect, it } from "vitest";
import type { Lodging } from "../collab/lodging";
import type { Route } from "../collab/route";
import { describeImpact, periodImpact } from "./periodEdit";

const route: Route = {
  days: new Map([
    [1, ["a"]],
    [2, ["b", "c"]],
    [3, []],
    [4, ["d"]],
  ]),
  unscheduled: [],
  dayOf: new Map(),
};

const stay = { pinId: "h", by: null, at: null };
const lodging: Lodging = {
  nightCount: 3,
  nights: new Map([
    [1, stay],
    [3, stay],
  ]),
};

describe("기간 고치기 안내", () => {
  it("줄인 기간 밖의 장소와 숙소 밤을 센다", () => {
    // 4일 → 2일(1박). Day 3은 비었다.
    const impact = periodImpact(route, lodging, "2027-03-14", "2027-03-15");
    expect(impact).toEqual({ days: [4], stops: 1, nights: [3] });
    expect(describeImpact(impact!)).toEqual([
      "Day 4의 장소 1곳이 기간 밖으로 나가요. 후보 탭의 'Day를 정하지 않은 확정 장소'에 보여요.",
      "3박째 숙소 확정이 숨겨져요.",
      "기간을 다시 늘리면 돌아와요.",
    ]);
  });

  it("날짜만 옮기거나 늘리면 숨기는 것이 없다", () => {
    const impact = periodImpact(route, lodging, "2027-05-01", "2027-05-04");
    expect(impact).toEqual({ days: [], stops: 0, nights: [] });
    expect(describeImpact(impact!)).toEqual([]);
  });

  it("당일치기로 줄이면 숙소 밤이 모두 숨겨진다", () => {
    const impact = periodImpact(route, lodging, "2027-03-14", "2027-03-14");
    expect(impact).toEqual({ days: [2, 4], stops: 3, nights: [1, 3] });
  });

  it("날짜가 틀리면 null이다", () => {
    expect(periodImpact(route, lodging, "2027-03-15", "2027-03-14")).toBeNull();
    expect(periodImpact(route, lodging, "", "")).toBeNull();
  });
});
