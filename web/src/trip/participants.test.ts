import { describe, expect, it } from "vitest";
import {
  findSameNickname,
  GONE_COLOR,
  grayOutGone,
  rejoinCandidates,
} from "./participants";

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

describe("grayOutGone", () => {
  it("나간 사람과 내보낸 사람만 회색으로 그린다. 그 색을 새 사람이 쓸 수 있다 (결정 0091)", () => {
    const gone = { ...minji, removed: true };
    const newcomer = {
      id: "p-4",
      nickname: "수아",
      color: "#DB2777",
      owner: false,
    };
    const shown = grayOutGone([owner, gone, newcomer]);
    expect(shown.map((p) => p.color)).toEqual([
      "#2563EB",
      GONE_COLOR,
      "#DB2777",
    ]);
    // 이름과 id는 그대로다. 남은 표와 글의 이름을 찾는 데 쓴다.
    expect(shown[1]).toEqual({ ...gone, color: GONE_COLOR });
    // 지금 있는 사람은 같은 객체를 그대로 둔다.
    expect(shown[0]).toBe(owner);
    expect(grayOutGone(shown)[1]).toBe(shown[1]);
  });
});
