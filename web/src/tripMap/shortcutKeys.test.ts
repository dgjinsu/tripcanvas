// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { isChatKey, hearsSingleKey } from "./shortcutKeys";
import { setSingleKeys } from "./shortcutSetting";

type ChatKeyEvent = Parameters<typeof isChatKey>[0];

const key = (fields: Partial<ChatKeyEvent> = {}): ChatKeyEvent => ({
  key: "/",
  code: "Slash",
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  repeat: false,
  isComposing: false,
  defaultPrevented: false,
  target: document.body,
  ...fields,
});

/** html을 페이지에 넣고 [data-target]을 돌려준다 */
function put(html: string): Element {
  document.body.innerHTML = html;
  return document.querySelector("[data-target]")!;
}

afterEach(() => {
  document.body.innerHTML = "";
  setSingleKeys(true);
});

describe("글자 하나짜리 단축키", () => {
  it("지도, 단추, 창에서 누르면 듣는다", () => {
    expect(hearsSingleKey(key())).toBe(true);
    expect(hearsSingleKey(key({ target: window }))).toBe(true);
    expect(
      hearsSingleKey(key({ target: put("<button data-target>숙소</button>") })),
    ).toBe(true);
  });

  it.each([
    "<input data-target>",
    "<textarea data-target></textarea>",
    "<select data-target></select>",
  ])("%s에서는 듣지 않는다", (html) => {
    expect(hearsSingleKey(key({ target: put(html) }))).toBe(false);
  });

  it("대화상자가 떠 있으면 초점이 어디 있든 듣지 않는다", () => {
    put('<div role="dialog" aria-modal="true"></div>');
    expect(hearsSingleKey(key())).toBe(false);
  });

  it.each([
    "ctrlKey",
    "metaKey",
    "altKey",
    "repeat",
    "isComposing",
    "defaultPrevented",
  ] as const)("%s이면 듣지 않는다", (field) => {
    expect(hearsSingleKey(key({ [field]: true }))).toBe(false);
  });
});

describe("커서 채팅을 여는 키", () => {
  it("자판이 달라 Shift와 함께 눌러도 글자가 /이면 연다", () => {
    expect(isChatKey(key())).toBe(true);
    expect(isChatKey(key({ code: "Digit7", shiftKey: true }))).toBe(true);
    expect(isChatKey(key({ code: "NumpadDivide" }))).toBe(true);
  });

  it("한글 입력기가 키를 먼저 가져가면 자리로 본다", () => {
    expect(isChatKey(key({ key: "Process" }))).toBe(true);
    expect(isChatKey(key({ key: "Process", shiftKey: true }))).toBe(false);
    expect(isChatKey(key({ key: "Process", code: "KeyR" }))).toBe(false);
  });

  it.each([
    '<section class="pin-page-panel"><button data-target></button></section>',
    '<div role="dialog"><button data-target></button></div>',
  ])("%s에서는 열지 않는다", (html) => {
    expect(isChatKey(key({ target: put(html) }))).toBe(false);
  });

  it("한 글자 키를 꺼 두었으면 열지 않는다", () => {
    setSingleKeys(false);
    expect(isChatKey(key())).toBe(false);
    setSingleKeys(true);
    expect(isChatKey(key())).toBe(true);
  });

  it("다른 글자와 ?는 아니다", () => {
    expect(isChatKey(key({ key: "?", shiftKey: true }))).toBe(false);
    expect(isChatKey(key({ key: "a", code: "KeyA" }))).toBe(false);
  });
});
