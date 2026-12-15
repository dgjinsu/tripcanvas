import { describe, expect, it } from "vitest";
import { hasFinalConsonant, withSubject, withTopic } from "./korean";

describe("withTopic", () => {
  it("받침이 있으면 은, 없으면 는을 붙인다", () => {
    expect(withTopic("파랑")).toBe("파랑은");
    expect(withTopic("보라")).toBe("보라는");
    expect(withTopic("분홍, 보라")).toBe("분홍, 보라는");
  });

  it("한글이 아니면 받침이 없다고 본다", () => {
    expect(hasFinalConsonant("abc")).toBe(false);
    expect(hasFinalConsonant("")).toBe(false);
  });
});

describe("withSubject", () => {
  it("받침이 있으면 이, 없으면 가를 붙인다", () => {
    expect(withSubject("서연")).toBe("서연이");
    expect(withSubject("민지, 준호")).toBe("민지, 준호가");
  });
});
