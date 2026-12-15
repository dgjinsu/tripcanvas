// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DROP_ATTRIBUTES,
  dropIndex,
  findDropTarget,
  neighborsAt,
  sameDropTarget,
  stepNeighbors,
} from "./routeDrag";

describe("이웃 고르기", () => {
  const list = ["a", "b", "c", "d"];

  it("끄는 핀을 뺀 목록의 자리로 앞뒤 이웃을 고른다", () => {
    expect(neighborsAt(list, "d", 0)).toEqual({ before: null, after: "a" });
    expect(neighborsAt(list, "d", 1)).toEqual({ before: "a", after: "b" });
    expect(neighborsAt(list, "a", 3)).toEqual({ before: "d", after: null });
    expect(neighborsAt(list, "x", 9)).toEqual({ before: "d", after: null });
    expect(neighborsAt([], "x", 0)).toEqual({ before: null, after: null });
  });

  it("키보드로 한 칸 옮기는 이웃. 끝에서는 null이다", () => {
    expect(stepNeighbors(list, "c", -1)).toEqual({
      before: "a",
      after: "b",
      index: 1,
    });
    expect(stepNeighbors(list, "b", 1)).toEqual({
      before: "c",
      after: "d",
      index: 2,
    });
    expect(stepNeighbors(list, "a", -1)).toBeNull();
    expect(stepNeighbors(list, "d", 1)).toBeNull();
    expect(stepNeighbors(list, "x", 1)).toBeNull();
  });

  it("포인터가 줄 가운데보다 위면 그 줄 앞이다", () => {
    expect(dropIndex([10, 30, 50], 5)).toBe(0);
    expect(dropIndex([10, 30, 50], 29)).toBe(1);
    expect(dropIndex([10, 30, 50], 31)).toBe(2);
    expect(dropIndex([10, 30, 50], 99)).toBe(3);
    expect(dropIndex([], 0)).toBe(0);
  });

  it("같은 자리인지 본다", () => {
    expect(sameDropTarget(null, null)).toBe(true);
    expect(
      sameDropTarget({ kind: "day", day: 1 }, { kind: "day", day: 1 }),
    ).toBe(true);
    expect(
      sameDropTarget({ kind: "day", day: 1 }, { kind: "day", day: 2 }),
    ).toBe(false);
    expect(
      sameDropTarget(
        { kind: "list", day: 1, index: 0 },
        { kind: "list", day: 1, index: 1 },
      ),
    ).toBe(false);
    expect(
      sameDropTarget({ kind: "unscheduled" }, { kind: "unscheduled" }),
    ).toBe(true);
    expect(sameDropTarget({ kind: "unscheduled" }, null)).toBe(false);
  });
});

describe("놓을 자리 찾기", () => {
  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  function build() {
    document.body.innerHTML = `
      <button ${DROP_ATTRIBUTES.day}="2"><span id="tab-text">Day 2</span></button>
      <button ${DROP_ATTRIBUTES.unscheduled}>후보</button>
      <ul ${DROP_ATTRIBUTES.list}="1">
        <li ${DROP_ATTRIBUTES.row}="a" id="a"></li>
        <li ${DROP_ATTRIBUTES.row}="b" id="b"></li>
        <li ${DROP_ATTRIBUTES.row}="c" id="c"></li>
      </ul>
      <p id="outside"></p>`;
    // 줄은 위에서부터 20px씩 쌓여 있다.
    ["a", "b", "c"].forEach((id, i) => {
      vi.spyOn(
        document.getElementById(id)!,
        "getBoundingClientRect",
      ).mockReturnValue(new DOMRect(0, i * 20, 100, 20));
    });
  }

  function hit(id: string | null) {
    const element =
      id === null
        ? null
        : (document.getElementById(id) ?? document.querySelector(id));
    document.elementFromPoint = vi.fn(() => element);
  }

  it("Day 탭과 후보 탭을 알아본다. 탭 안의 글자 위여도 같다", () => {
    build();
    hit("tab-text");
    expect(findDropTarget(document, 0, 0, "a")).toEqual({
      kind: "day",
      day: 2,
    });
    hit(`[${DROP_ATTRIBUTES.unscheduled}]`);
    expect(findDropTarget(document, 0, 0, "a")).toEqual({
      kind: "unscheduled",
    });
  });

  it("목록 위면 끄는 줄을 빼고 자리를 센다", () => {
    build();
    hit("b");
    // b(가운데 30)보다 위, a(가운데 10)보다 아래 → a를 뺀 [b, c]에서 0번째
    expect(findDropTarget(document, 0, 15, "a")).toEqual({
      kind: "list",
      day: 1,
      index: 0,
    });
    expect(findDropTarget(document, 0, 55, "a")).toEqual({
      kind: "list",
      day: 1,
      index: 2,
    });
    expect(findDropTarget(document, 0, 15, "c")).toEqual({
      kind: "list",
      day: 1,
      index: 1,
    });
  });

  it("놓을 자리가 아니면 null이다", () => {
    build();
    hit("outside");
    expect(findDropTarget(document, 0, 0, "a")).toBeNull();
    hit(null);
    expect(findDropTarget(document, 0, 0, "a")).toBeNull();
  });
});
