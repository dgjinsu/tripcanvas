import { describe, expect, it } from "vitest";
import { followersText, stoppedText } from "./followText";

const person = (nickname: string) => ({
  id: nickname,
  nickname,
  color: "#DB2777",
});

describe("따라가기 안내 글", () => {
  it("따라오는 사람은 둘까지 이름을 적는다", () => {
    expect(followersText([])).toBeNull();
    expect(followersText([person("민지")])).toBe(
      "민지가 내 화면을 보고 있어요",
    );
    expect(followersText([person("민지"), person("서연")])).toBe(
      "민지, 서연이 내 화면을 보고 있어요",
    );
    expect(
      followersText([person("민지"), person("서연"), person("준호")]),
    ).toBe("민지 외 2명이 내 화면을 보고 있어요");
  });

  it("저절로 멈춘 까닭을 알린다", () => {
    expect(stoppedText(null)).toBeNull();
    expect(stoppedText({ nickname: "민지", reason: "gone" })).toBe(
      "민지 화면과 연결이 끊겨 따라가기를 멈췄어요.",
    );
    expect(stoppedText({ nickname: "민지", reason: "mutual" })).toBe(
      "서로 따라가게 되어 민지 화면 따라가기를 멈췄어요.",
    );
  });
});
