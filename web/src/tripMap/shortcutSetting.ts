// 한 글자 단축키를 켜고 끄는 설정(결정 0057). 이 기기의 localStorage에만 둔다.

export const SINGLE_KEYS_KEY = "tripcanvas.shortcuts";

const listeners = new Set<() => void>();
/** 저장소를 쓸 수 없는 브라우저에서 고른 값. 화면을 닫을 때까지만 남는다 */
let unsaved: boolean | null = null;

/** 한 글자 단축키를 듣는지. 고른 적이 없으면 듣는다 */
export function singleKeysOn(): boolean {
  if (unsaved !== null) {
    return unsaved;
  }
  try {
    return localStorage.getItem(SINGLE_KEYS_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSingleKeys(on: boolean): void {
  try {
    if (on) {
      localStorage.removeItem(SINGLE_KEYS_KEY);
    } else {
      localStorage.setItem(SINGLE_KEYS_KEY, "off");
    }
    unsaved = null;
  } catch {
    unsaved = on;
  }
  for (const listener of listeners) {
    listener();
  }
}

/** 설정이 바뀌면 부른다. 다른 탭에서 바꾼 것도 알린다 */
export function subscribeSingleKeys(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}
