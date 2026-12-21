// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { undoKeyAction, type KeyLike } from "./undoKeys";

const key = (fields: Partial<KeyLike>): KeyLike => ({
  key: "z",
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  target: document.body,
  ...fields,
});

describe("되돌리기 단축키", () => {
  it("Ctrl·Cmd+Z는 되돌리기, Shift를 더하거나 Ctrl+Y면 다시 하기다", () => {
    expect(undoKeyAction(key({ ctrlKey: true }))).toBe("undo");
    expect(undoKeyAction(key({ metaKey: true }))).toBe("undo");
    expect(
      undoKeyAction(key({ ctrlKey: true, shiftKey: true, key: "Z" })),
    ).toBe("redo");
    expect(undoKeyAction(key({ ctrlKey: true, key: "y" }))).toBe("redo");
  });

  it("한글을 켜 둔 자판에서도 듣는다", () => {
    expect(undoKeyAction(key({ ctrlKey: true, key: "ㅋ", code: "KeyZ" }))).toBe(
      "undo",
    );
    expect(
      undoKeyAction(
        key({ ctrlKey: true, shiftKey: true, key: "Process", code: "KeyZ" }),
      ),
    ).toBe("redo");
  });

  it("체크 칸은 글을 쓰는 칸이 아니다", () => {
    const box = document.createElement("input");
    box.type = "checkbox";
    expect(undoKeyAction(key({ ctrlKey: true, target: box }))).toBe("undo");
  });

  it("입력칸 안이거나 다른 조합이면 넘긴다", () => {
    expect(
      undoKeyAction(
        key({ ctrlKey: true, target: document.createElement("input") }),
      ),
    ).toBeNull();
    expect(undoKeyAction(key({}))).toBeNull();
    expect(undoKeyAction(key({ ctrlKey: true, altKey: true }))).toBeNull();
    expect(undoKeyAction(key({ metaKey: true, key: "y" }))).toBeNull();
  });
});
