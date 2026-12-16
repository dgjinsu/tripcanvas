// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { hearsSingleKey, type SingleKeyEvent } from "./shortcutKeys";

const key = (fields: Partial<SingleKeyEvent> = {}): SingleKeyEvent => ({
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  repeat: false,
  isComposing: false,
  defaultPrevented: false,
  target: document.body,
  ...fields,
});

afterEach(() => document.body.replaceChildren());

describe("한 글자 키를 들을 때", () => {
  it("글을 쓰지 않을 때만 듣는다", () => {
    expect(hearsSingleKey(key())).toBe(true);
    expect(
      hearsSingleKey(key({ target: document.createElement("button") })),
    ).toBe(true);
    for (const tag of ["input", "textarea", "select"]) {
      expect(hearsSingleKey(key({ target: document.createElement(tag) }))).toBe(
        false,
      );
    }
  });

  it("보조 키, 되풀이, 조합 중인 키, 이미 쓴 키는 듣지 않는다", () => {
    for (const field of [
      "ctrlKey",
      "metaKey",
      "altKey",
      "repeat",
      "isComposing",
      "defaultPrevented",
    ] as const) {
      expect(hearsSingleKey(key({ [field]: true }))).toBe(false);
    }
  });

  it("대화상자가 열려 있으면 듣지 않는다", () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("aria-modal", "true");
    document.body.append(dialog);
    expect(hearsSingleKey(key())).toBe(false);
  });
});
