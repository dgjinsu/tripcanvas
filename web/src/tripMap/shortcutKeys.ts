// 글자 하나짜리 단축키(결정 0056). 들을 때인지와 어느 키인지만 정한다. 듣는 자리는 TripMapScreen의 onKey 하나다.
import { isTextTarget } from "./undoKeys";

export interface ShortcutKeyLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  repeat: boolean;
  isComposing: boolean;
  defaultPrevented: boolean;
  target: EventTarget | null;
}

/** 이 안에서는 글자 키를 듣지 않는다. 핀 페이지는 편집기가 글자 키를 쓴다 */
const OWN_KEYS = '[role="dialog"], .pin-page-panel';

/**
 * 글자 하나짜리 단축키를 들을 때인가.
 * 글을 쓰는 칸, 핀 페이지, 대화상자 안이거나 대화상자가 떠 있으면 듣지 않는다.
 * Ctrl·Alt·Cmd와 함께 누른 것은 브라우저와 다른 단축키의 것이다. 누르고 있어 되풀이되는 것도 듣지 않는다.
 */
export function isShortcutPress(event: ShortcutKeyLike): boolean {
  if (
    event.defaultPrevented ||
    event.repeat ||
    event.isComposing ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    isTextTarget(event.target)
  ) {
    return false;
  }
  if (event.target instanceof Element && event.target.closest(OWN_KEYS)) {
    return false;
  }
  // 대화상자 안의 초점이 사라지면 target이 body다.
  return document.querySelector('[aria-modal="true"]') === null;
}

/**
 * 커서 채팅을 여는 `/`인가.
 * 자판마다 `/`의 자리가 달라 글자(key)로 본다. 한글 입력기가 키를 먼저 가져가면 key가 "Process"라 자리(code)로 본다.
 */
export function isChatKey(event: ShortcutKeyLike): boolean {
  return (
    isShortcutPress(event) &&
    (event.key === "/" ||
      (event.key === "Process" && event.code === "Slash" && !event.shiftKey))
  );
}
