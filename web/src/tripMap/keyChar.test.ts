import { describe, expect, it } from "vitest";
import { keyChar } from "./keyChar";

const char = (key: string, code = "", shiftKey = false) =>
  keyChar({ key, code, shiftKey });

describe("누른 키의 글자", () => {
  it("영문자와 기호는 적힌 글자를 따른다. Caps Lock도 같다", () => {
    expect(char("v", "KeyV")).toBe("v");
    expect(char("V", "KeyV")).toBe("v");
    expect(char("?", "Slash", true)).toBe("?");
    expect(char("3", "Numpad3")).toBe("3");
    // 드보락처럼 자리가 다른 자판. 자리는 K지만 적힌 글자는 V다.
    expect(char("v", "Period")).toBe("v");
  });

  it("한글을 켜 두면 자리로 찾는다", () => {
    expect(char("ㅍ", "KeyV")).toBe("v");
    expect(char("Process", "KeyB")).toBe("b");
    expect(char("Process", "Digit2")).toBe("2");
    expect(char("Process", "Slash", true)).toBe("?");
    expect(char("Process", "Slash")).toBe("/");
    expect(char("Process", "BracketRight")).toBe("]");
  });

  it("글자가 아닌 키는 null이다", () => {
    expect(char("Escape", "Escape")).toBeNull();
    expect(char("ArrowUp", "ArrowUp")).toBeNull();
    expect(char(" ", "Space")).toBeNull();
    // Num Lock을 끈 숫자판
    expect(char("End", "Numpad1")).toBeNull();
    expect(char("Process", "Digit2", true)).toBeNull();
  });
});
