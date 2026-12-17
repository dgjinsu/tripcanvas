import { describe, expect, it } from "vitest";
import { CHAT_MAX, cleanChat, parseChat } from "./chatText";

const RLO = String.fromCharCode(0x202e);

describe("커서 채팅의 글", () => {
  it("보낼 글은 줄바꿈과 글 방향 문자를 빈칸으로 바꾸고 앞뒤 빈칸을 뺀다", () => {
    expect(cleanChat("  여기\r\n어때? ")).toBe("여기 어때?");
    expect(cleanChat(`가${RLO}나`)).toBe("가 나");
    expect(cleanChat(" \n\t")).toBeNull();
    expect(cleanChat("")).toBeNull();
  });

  it("보낼 글은 80자에서 자르고 이모지를 반으로 자르지 않는다", () => {
    expect(cleanChat("가".repeat(CHAT_MAX + 5))).toBe("가".repeat(CHAT_MAX));
    expect(cleanChat("🍜".repeat(CHAT_MAX + 1))).toBe("🍜".repeat(CHAT_MAX));
    expect(parseChat(cleanChat("🍜".repeat(200)))).toBe("🍜".repeat(CHAT_MAX));
  });

  it("받은 글은 글이고 80자 안일 때만 쓴다. 다듬는 것은 같다", () => {
    expect(parseChat("여기 어때?")).toBe("여기 어때?");
    expect(parseChat("가".repeat(CHAT_MAX))).toHaveLength(CHAT_MAX);
    expect(parseChat("가".repeat(CHAT_MAX + 1))).toBeNull();
    expect(parseChat("x".repeat(100_000))).toBeNull();
    expect(parseChat(`가${RLO}나`)).toBe("가 나");
    for (const bad of [null, undefined, 1, {}, ["a"], "", " "]) {
      expect(parseChat(bad)).toBeNull();
    }
  });
});
