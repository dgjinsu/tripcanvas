import { describe, expect, it } from "vitest";
import type { Pin } from "../collab/pins";
import type { Route } from "../collab/route";
import {
  dropEffect,
  boardDrop,
  dropHint,
  dropMessage,
  edgeScroll,
  sideStep,
} from "./boardViews";

const route: Route = {
  days: new Map([
    [1, ["a", "b", "c"]],
    [2, ["d"]],
  ]),
  unscheduled: ["loose"],
  dayOf: new Map([
    ["a", 1],
    ["b", 1],
    ["c", 1],
    ["d", 2],
  ]),
};

describe("보드에서 놓은 자리", () => {
  it("Day 칸이면 끄는 카드를 뺀 목록의 이웃 사이다", () => {
    expect(boardDrop(route, "new", { kind: "list", day: 1, index: 1 })).toEqual(
      { kind: "place", day: 1, index: 1, before: "a", after: "b" },
    );
    // 같은 칸 안에서 a를 맨 뒤로
    expect(boardDrop(route, "a", { kind: "list", day: 1, index: 2 })).toEqual({
      kind: "place",
      day: 1,
      index: 2,
      before: "c",
      after: null,
    });
    // 빈 Day
    expect(boardDrop(route, "a", { kind: "list", day: 3, index: 0 })).toEqual({
      kind: "place",
      day: 3,
      index: 0,
      before: null,
      after: null,
    });
  });

  it("놓는 사이 줄이 줄었으면 맨 뒤로 맞춘다", () => {
    expect(boardDrop(route, "a", { kind: "list", day: 2, index: 5 })).toEqual({
      kind: "place",
      day: 2,
      index: 1,
      before: "d",
      after: null,
    });
  });

  it("후보 칸은 Day가 있는 장소만 Day를 뺀다. 후보와 Day가 없는 확정 장소는 그대로 둔다", () => {
    const target = { kind: "unscheduled" } as const;
    expect(boardDrop(route, "a", target)).toEqual({ kind: "clearDay" });
    expect(boardDrop(route, "new", target)).toBeNull();
    expect(boardDrop(route, "loose", target)).toBeNull();
  });
});

describe("끄는 카드를 놓으면 생기는 일", () => {
  const pin: Pin = {
    id: "p1",
    kind: "dropped",
    position: null,
    category: "food",
    createdBy: null,
    createdAt: null,
  };
  const confirmed = { by: null, at: null };

  it("후보는 확정하고, 끄는 사이 남이 자리로 정했으면 놓지 않는다", () => {
    expect(dropEffect(pin, true)).toBe("confirm");
    expect(dropEffect({ ...pin, takenBy: "slot" }, true)).toBeNull();
    expect(dropEffect({ ...pin, confirmed, takenBy: "slot" }, true)).toBe(
      "move",
    );
  });
});

describe("키보드로 옆 칸", () => {
  it("후보, Day 1, Day 2 순서로 옮기고 새 칸의 맨 뒤로 간다", () => {
    expect(sideStep(route, "new", 3, 1)).toEqual({
      kind: "place",
      day: 1,
      index: 3,
      before: "c",
      after: null,
    });
    expect(sideStep(route, "b", 3, 1)).toMatchObject({ day: 2, index: 1 });
    expect(sideStep(route, "d", 3, -1)).toMatchObject({ day: 1, index: 3 });
    expect(sideStep(route, "b", 3, -1)).toEqual({ kind: "clearDay" });
  });

  it("양 끝에서는 움직이지 않는다", () => {
    expect(sideStep(route, "new", 3, -1)).toBeNull();
    expect(sideStep(route, "loose", 3, -1)).toBeNull();
    expect(sideStep(route, "d", 2, 1)).toBeNull();
    // 당일치기도 Day 1은 있다. 기간이 틀린 여행은 Day가 없다.
    expect(sideStep(route, "new", 0, 1)).toBeNull();
  });
});

describe("보드의 말", () => {
  it("후보면 확정된다고 알린다", () => {
    const drop = {
      kind: "place",
      day: 2,
      index: 0,
      before: null,
      after: null,
    } as const;
    expect(dropMessage("국제시장", drop, true)).toBe(
      "국제시장: Day 2의 1번째로 확정했어요.",
    );
    expect(dropMessage("국제시장", drop, false)).toBe(
      "국제시장: Day 2의 1번째로 옮겼어요.",
    );
    expect(dropMessage("국제시장", { kind: "clearDay" }, false)).toBe(
      "국제시장: Day를 뺐어요. 확정은 그대로예요.",
    );
    expect(dropHint(2, 0, true)).toBe("여기에 놓으면 Day 2의 1번째로 확정돼요");
    expect(dropHint(2, 0, false)).toBe("여기에 놓으면 1번째가 돼요");
  });
});

describe("가장자리 밀기", () => {
  it("가운데와 상자 밖에서는 밀지 않고, 가장자리에 가까울수록 빠르다", () => {
    expect(edgeScroll(500, 0, 1000)).toBe(0);
    expect(edgeScroll(-1, 0, 1000)).toBe(0);
    expect(edgeScroll(1001, 0, 1000)).toBe(0);
    expect(edgeScroll(0, 0, 1000)).toBe(-18);
    expect(edgeScroll(1000, 0, 1000)).toBe(18);
    expect(edgeScroll(60, 0, 1000)).toBeGreaterThan(-3);
    expect(edgeScroll(60, 0, 1000)).toBeLessThan(0);
  });

  it("작은 상자에서는 가장자리도 좁다. 크기가 없으면 밀지 않는다", () => {
    expect(edgeScroll(40, 0, 100)).toBe(0);
    expect(edgeScroll(0, 0, 0)).toBe(0);
  });
});
