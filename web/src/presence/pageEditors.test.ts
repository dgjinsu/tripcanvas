import { describe, expect, it } from "vitest";
import { pagePeople, pagePeopleKey } from "./pageEditors";

const minji = { id: "u2", nickname: "민지", color: "#DB2777" };
const junho = { id: "u3", nickname: "준호", color: "#047857" };
const me = { id: "u1", nickname: "나", color: "#2563EB" };
const caret = { anchor: { type: null }, head: { type: null } };

describe("pagePeople", () => {
  it("나를 빼고, 편집 중인 사람을 먼저 보여 준다", () => {
    const states = new Map<number, Record<string, unknown>>([
      [1, { participant: me, cursor: caret }],
      [2, { participant: junho, cursor: null }],
      [3, { participant: minji, cursor: caret }],
    ]);
    expect(pagePeople(states, "u1")).toEqual([
      { ...minji, editing: true },
      { ...junho, editing: false },
    ]);
  });

  it("한 사람의 기기 여럿은 한 번만 보이고, 하나라도 편집 중이면 편집 중이다", () => {
    const states = new Map<number, Record<string, unknown>>([
      [5, { participant: { ...minji, nickname: "민지(폰)" }, cursor: caret }],
      [4, { participant: minji }],
    ]);
    expect(pagePeople(states, "u1")).toEqual([{ ...minji, editing: true }]);
  });

  it("참여자가 없거나 색이 틀린 기기는 뺀다", () => {
    const states = new Map<number, Record<string, unknown>>([
      [1, { user: { name: "누군가", color: "#000000" }, cursor: caret }],
      [2, { participant: { ...minji, color: "red;background:url(x)" } }],
    ]);
    expect(pagePeople(states, "u1")).toEqual([]);
  });

  it("남의 글자 위치만 움직였으면 열쇠가 같다", () => {
    const a = pagePeople(
      new Map([[2, { participant: minji, cursor: caret }]]),
      "u1",
    );
    const b = pagePeople(
      new Map([[2, { participant: minji, cursor: { ...caret, x: 1 } }]]),
      "u1",
    );
    expect(pagePeopleKey(a)).toBe(pagePeopleKey(b));
  });
});
