// 되돌리기 단축키(결정 0016). 입력칸에 글을 쓰는 중에는 입력칸의 되돌리기를 쓴다.
import { keyChar } from "./keyChar";

export interface KeyLike {
  key: string;
  /** 자판의 자리. 한글을 켜 두어 `key`가 영문자가 아닐 때 본다 */
  code?: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  target: EventTarget | null;
}

export type UndoAction = "undo" | "redo";

/** 글을 쓰는 칸이다. 이 안의 단축키는 칸이 먼저 쓴다. 체크 칸은 글을 쓰지 않는다 */
export function isTextTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined" || !(target instanceof HTMLElement)) {
    return false;
  }
  return (
    target.isContentEditable ||
    (target instanceof HTMLInputElement && target.type !== "checkbox") ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

/**
 * Ctrl+Z(맥 Cmd+Z)는 되돌리기, Ctrl+Shift+Z(맥 Cmd+Shift+Z)와 Ctrl+Y는 다시 하기다.
 * 입력칸 안이거나 다른 조합이면 null이다.
 */
export function undoKeyAction(event: KeyLike): UndoAction | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey) {
    return null;
  }
  if (isTextTarget(event.target)) {
    return null;
  }
  const key = keyChar(event);
  if (key === "z") {
    return event.shiftKey ? "redo" : "undo";
  }
  if (key === "y" && event.ctrlKey && !event.shiftKey) {
    return "redo";
  }
  return null;
}
