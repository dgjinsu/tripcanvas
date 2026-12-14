import { describe, expect, it } from "vitest";
import { findSameNickname, rejoinCandidates } from "./participants";

const owner = { id: "p-1", nickname: "진수", color: "#2563EB", owner: true };
const minji = { id: "p-2", nickname: "민지", color: "#DB2777", owner: false };
const junho = { id: "p-3", nickname: "준호", color: "#047857", owner: false };

describe("rejoinCandidates", () => {
  it("만든 사람을 뺀다", () => {
    expect(rejoinCandidates([owner, minji, junho])).toEqual([minji, junho]);
  });

  it("만든 사람은 색이 아니라 owner로 알아본다", () => {
    const blueGuest = { ...minji, color: "#2563EB" };
    const otherColorOwner = { ...owner, color: "#0E7490" };
    expect(rejoinCandidates([otherColorOwner, blueGuest])).toEqual([blueGuest]);
  });
});

describe("findSameNickname", () => {
  it("앞뒤 공백을 지우고 같은 이름을 찾는다", () => {
    expect(findSameNickname([minji, junho], " 준호 ")).toBe(junho);
    expect(findSameNickname([minji, junho], "서연")).toBeUndefined();
  });
});
