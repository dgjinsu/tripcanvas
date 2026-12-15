import { describe, expect, it } from "vitest";
import { countPastedCandidates, pasteProblem } from "./pastedText";

describe("붙여 넣은 글 재기", () => {
  it("서버처럼 링크마다, 이름 줄마다 센다", () => {
    const text = [
      "- 자갈치시장",
      "",
      "1. 감천문화마을",
      "여기 가자 https://a.example.com/x. 그리고 https://b.example.com/(y)",
      "• 자갈치시장",
      "https://a.example.com/x",
      "   ",
    ].join("\r\n");
    // 자갈치시장(겹침 하나), 감천문화마을, 링크 둘(겹침 하나)
    expect(countPastedCandidates(text)).toBe(4);
  });

  it("짝이 없는 닫는 괄호와 문장 부호는 링크에서 뗀다", () => {
    expect(
      countPastedCandidates(
        "(https://a.example.com/x)\nhttps://a.example.com/x",
      ),
    ).toBe(1);
  });

  it("비었거나, 10,000자를 넘거나, 20개를 넘으면 막는다", () => {
    expect(pasteProblem(" \n ")).toBe("empty");
    expect(pasteProblem("가".repeat(10_001))).toBe("tooLong");
    const lines = Array.from({ length: 21 }, (_, i) => `장소 ${i}`);
    expect(pasteProblem(lines.join("\n"))).toBe("tooMany");
    expect(pasteProblem(lines.slice(1).join("\n"))).toBeNull();
  });
});
