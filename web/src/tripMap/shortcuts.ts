// 데스크톱 여행 화면의 한 글자 단축키 표(결정 0057). 키 받기, 도움말, 툴팁이 이 표를 함께 읽는다.
import { keyChar } from "./keyChar";

export type ShortcutId =
  | "search"
  | "paste"
  | "lodging"
  | "board"
  | "all"
  | "day"
  | "candidates"
  | "previousTab"
  | "nextTab"
  | "vote"
  | "help";

interface Shortcut {
  id: ShortcutId;
  /** 자판에서 찾을 글자. 소문자로 적는다 */
  chars: string;
  /** 도움말과 툴팁에 적을 키 */
  label: string;
  text: string;
  /** 편집 권한이 있어야 쓴다 */
  edit?: true;
  /** 여행 카드의 탭을 바꾼다. 보드 보기에는 탭이 없다 */
  tabs?: true;
}

export const SHORTCUTS: readonly Shortcut[] = [
  {
    id: "search",
    chars: "s",
    label: "S",
    text: "장소 검색칸으로 가기",
    edit: true,
  },
  { id: "paste", chars: "p", label: "P", text: "붙여넣기 열기", edit: true },
  { id: "lodging", chars: "l", label: "L", text: "숙소 비교 열기" },
  {
    id: "board",
    chars: "b",
    label: "B",
    text: "보드 보기와 지도 보기 바꾸기",
  },
  {
    id: "all",
    chars: "a",
    label: "A",
    text: "전체 일정 보기",
    tabs: true,
  },
  {
    id: "day",
    chars: "123456789",
    label: "1 ~ 9",
    text: "그 번호의 Day 보기",
    tabs: true,
  },
  {
    id: "candidates",
    chars: "0",
    label: "0",
    text: "후보 목록 보기",
    tabs: true,
  },
  {
    id: "previousTab",
    chars: "[",
    label: "[",
    text: "앞 탭 보기",
    tabs: true,
  },
  { id: "nextTab", chars: "]", label: "]", text: "다음 탭 보기", tabs: true },
  {
    id: "vote",
    chars: "v",
    label: "V",
    text: "카드를 연 장소에 투표하거나 취소하기",
    edit: true,
  },
  { id: "help", chars: "?", label: "?", text: "단축키 보기" },
];

export interface ShortcutPress {
  id: ShortcutId;
  char: string;
}

/** 누른 키가 뜻하는 단축키. 지금 권한과 화면에서 쓸 수 없으면 null이다 */
export function shortcutOf(
  event: { key: string; code?: string; shiftKey: boolean },
  { canEdit, board }: { canEdit: boolean; board: boolean },
): ShortcutPress | null {
  const char = keyChar(event);
  if (char === null || (event.shiftKey && char !== "?")) {
    return null;
  }
  const found = SHORTCUTS.find((s) => s.chars.includes(char));
  if (!found || (found.edit && !canEdit) || (found.tabs && board)) {
    return null;
  }
  return { id: found.id, char };
}

/** 툴팁과 도움말에 적을 되돌리기 키. 맥은 ⌘를 쓴다 */
export function undoLabels(platform: string): { undo: string; redo: string } {
  return /mac|iphone|ipad/i.test(platform)
    ? { undo: "⌘Z", redo: "⇧⌘Z" }
    : { undo: "Ctrl+Z", redo: "Ctrl+Shift+Z" };
}
