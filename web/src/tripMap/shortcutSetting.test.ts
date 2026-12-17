// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  setSingleKeys,
  SINGLE_KEYS_KEY,
  singleKeysOn,
  subscribeSingleKeys,
} from "./shortcutSetting";

afterEach(() => {
  vi.unstubAllGlobals();
  setSingleKeys(true);
});

describe("한 글자 단축키 설정", () => {
  it("처음에는 켜져 있고, 끄면 이 기기에 적는다", () => {
    const listener = vi.fn();
    const stop = subscribeSingleKeys(listener);
    expect(singleKeysOn()).toBe(true);
    setSingleKeys(false);
    expect(singleKeysOn()).toBe(false);
    expect(localStorage.getItem(SINGLE_KEYS_KEY)).toBe("off");
    setSingleKeys(true);
    expect(localStorage.getItem(SINGLE_KEYS_KEY)).toBeNull();
    expect(listener).toHaveBeenCalledTimes(2);

    // 다른 탭에서 바꾼 것
    window.dispatchEvent(new StorageEvent("storage"));
    expect(listener).toHaveBeenCalledTimes(3);
    stop();
    setSingleKeys(true);
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("저장이 막혀도 이 화면에서는 꺼진다", () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("localStorage", {
      getItem: blocked,
      setItem: blocked,
      removeItem: blocked,
    });
    expect(singleKeysOn()).toBe(true);
    setSingleKeys(false);
    expect(singleKeysOn()).toBe(false);
    setSingleKeys(true);
    expect(singleKeysOn()).toBe(true);
  });
});
