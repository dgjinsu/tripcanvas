// 한 글자 단축키를 들을 때인지 정한다(결정 0057). 커서 채팅의 `/`도 여기서 알아본다(결정 0056).
import { singleKeysOn } from "./shortcutSetting";
import { isTextTarget } from "./undoKeys";

export interface SingleKeyEvent {
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  repeat: boolean;
  isComposing: boolean;
  defaultPrevented: boolean;
  target: EventTarget | null;
}

/** 대화상자가 열려 있는지. 뒤의 여행 화면은 키를 듣지 않는다 */
export function isDialogOpen(): boolean {
  return document.querySelector('[aria-modal="true"]') !== null;
}

/**
 * 한 글자 키를 들을 때인지. 글을 쓰는 중이거나 대화상자가 열려 있으면 듣지 않는다.
 * Ctrl·Alt·Cmd와 함께 누른 것은 브라우저와 다른 단축키의 것이다. 누르고 있어 되풀이되는 키도 듣지 않는다.
 * Shift는 부르는 쪽이 본다.
 */
export function hearsSingleKey(event: SingleKeyEvent): boolean {
  return (
    !event.defaultPrevented &&
    !event.isComposing &&
    !event.repeat &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !isTextTarget(event.target) &&
    !isDialogOpen()
  );
}

/** 이 안에서는 커서 채팅을 열지 않는다. 핀 페이지는 편집기가 `/`를 쓴다 */
const OWN_KEYS = '[role="dialog"], .pin-page-panel';

/**
 * 커서 채팅을 여는 `/`인가. 한 글자 키를 꺼 두었으면 듣지 않는다.
 * 자판마다 `/`의 자리가 달라 글자(key)로 본다. 한글 입력기가 키를 먼저 가져가면 key가 "Process"라 자리(code)로 본다.
 */
export function isChatKey(
  event: SingleKeyEvent & { key: string; code: string; shiftKey: boolean },
): boolean {
  return (
    singleKeysOn() &&
    hearsSingleKey(event) &&
    !(event.target instanceof Element && event.target.closest(OWN_KEYS)) &&
    (event.key === "/" ||
      (event.key === "Process" && event.code === "Slash" && !event.shiftKey))
  );
}
