// 핀 페이지 편집기 안에 그리는 남의 글자 위치. BlockNote 기본 모양(클래스)을 그대로 쓰고 받은 값만 거른다.
// 다른 기기가 보낸 값이라 믿지 않는다. 색은 #RRGGBB만 받는다(web/CLAUDE.md의 '지도와 접속 상태').

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
/** 색이 틀리면 쓰는 색. 흰 글자와 대비가 4.5:1을 넘는다 */
const FALLBACK_COLOR = "#3B424D";
const NAME_MAX = 30;

export interface CursorUser {
  name?: unknown;
  color?: unknown;
}

/** 받은 user 값을 그릴 수 있는 값으로 고친다 */
export function cursorLook(user: CursorUser): { name: string; color: string } {
  const name =
    typeof user.name === "string" && user.name.trim() !== ""
      ? Array.from(user.name.trim()).slice(0, NAME_MAX).join("")
      : "이름 없음";
  const color =
    typeof user.color === "string" && HEX_COLOR.test(user.color)
      ? user.color
      : FALLBACK_COLOR;
  return { name, color };
}

/** BlockNote `renderCursor`. 참여자 색은 모두 흰 글자와 대비가 맞아 글자는 흰색이다 */
export function renderPageCursor(user: CursorUser): HTMLElement {
  const { name, color } = cursorLook(user);
  const base = document.createElement("span");
  base.classList.add("bn-collaboration-cursor__base");
  const caret = document.createElement("span");
  caret.setAttribute("contenteditable", "false");
  caret.classList.add("bn-collaboration-cursor__caret");
  caret.style.backgroundColor = color;
  caret.style.color = "#FFFFFF";
  const label = document.createElement("span");
  label.classList.add("bn-collaboration-cursor__label");
  label.style.backgroundColor = color;
  label.style.color = "#FFFFFF";
  label.textContent = name;
  caret.append(label);
  // 글자 위치 앞뒤에 폭 없는 글자를 둔다. BlockNote 기본 모양과 같다.
  base.append("⁠", caret, "⁠");
  return base;
}
