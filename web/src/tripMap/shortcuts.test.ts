import { describe, expect, it } from "vitest";
import { SHORTCUTS, shortcutOf, undoLabels } from "./shortcuts";

const edit = { canEdit: true, board: false };
const press = (key: string, where = edit, shiftKey = false) =>
  shortcutOf({ key, shiftKey }, where);

describe("단축키 표", () => {
  it("같은 글자를 두 번 쓰지 않는다. 커서 채팅의 /는 비워 둔다", () => {
    const chars = SHORTCUTS.flatMap((s) => [...s.chars]);
    expect(new Set(chars).size).toBe(chars.length);
    expect(chars).not.toContain("/");
  });

  it("글자를 단축키로 바꾼다", () => {
    expect(press("s")?.id).toBe("search");
    expect(press("7")).toEqual({ id: "day", char: "7" });
    expect(press("0")?.id).toBe("candidates");
    expect(press("?", edit, true)?.id).toBe("help");
    expect(press("x")).toBeNull();
  });

  it("?가 아니면 Shift와 함께 누른 키는 듣지 않는다", () => {
    expect(press("V", edit, true)).toBeNull();
    // Caps Lock
    expect(press("V")?.id).toBe("vote");
  });

  it("보기 권한이면 고치는 키를, 보드 보기면 탭 키를 듣지 않는다", () => {
    const view = { canEdit: false, board: false };
    expect(["s", "p", "v"].map((key) => press(key, view))).toEqual([
      null,
      null,
      null,
    ]);
    expect(["l", "b", "1", "]"].map((key) => press(key, view)?.id)).toEqual([
      "lodging",
      "board",
      "day",
      "nextTab",
    ]);
    const board = { canEdit: true, board: true };
    expect(["1", "0", "[", "]"].map((key) => press(key, board))).toEqual([
      null,
      null,
      null,
      null,
    ]);
    expect(press("v", board)?.id).toBe("vote");
  });

  it("맥이면 되돌리기 키를 ⌘로 적는다", () => {
    expect(undoLabels("MacIntel").undo).toBe("⌘Z");
    expect(undoLabels("Win32").redo).toBe("Ctrl+Shift+Z");
  });
});
