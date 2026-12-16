// 한 글자 단축키를 들을 때인지 정한다(결정 0057).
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
 * 누르고 있어 되풀이되는 키도 듣지 않는다. 표가 켜졌다 꺼졌다 하지 않게 한다.
 * Shift는 부르는 쪽이 본다. `?`는 Shift와 함께 누른다.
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
