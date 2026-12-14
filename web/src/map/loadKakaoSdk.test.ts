// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Loader = typeof import("./loadKakaoSdk").loadKakaoSdk;
let loadKakaoSdk: Loader;

const scripts = () => [
  ...document.head.querySelectorAll<HTMLScriptElement>(
    'script[src^="https://dapi.kakao.com/"]',
  ),
];

beforeEach(async () => {
  // 모듈 안의 '불러오는 중' 약속을 테스트마다 새로 시작한다.
  vi.resetModules();
  ({ loadKakaoSdk } = await import("./loadKakaoSdk"));
});

afterEach(() => {
  for (const script of scripts()) {
    script.remove();
  }
  delete (globalThis as { kakao?: unknown }).kakao;
});

describe("loadKakaoSdk", () => {
  it("키가 없으면 스크립트를 넣지 않고 거절한다", async () => {
    await expect(loadKakaoSdk("")).rejects.toThrow("VITE_KAKAO_JS_KEY");
    await expect(loadKakaoSdk(undefined)).rejects.toThrow();
    expect(scripts()).toHaveLength(0);
  });

  it("JS 키로 스크립트를 한 번만 넣고, 받으면 kakao.maps.load로 나머지를 불러온다", async () => {
    const first = loadKakaoSdk("js key&x");
    const second = loadKakaoSdk("js key&x");
    expect(second).toBe(first);
    const [script] = scripts();
    expect(scripts()).toHaveLength(1);
    expect(script?.src).toBe(
      "https://dapi.kakao.com/v2/maps/sdk.js?appkey=js%20key%26x&autoload=false",
    );

    const load = vi.fn((callback: () => void) => callback());
    (globalThis as { kakao?: unknown }).kakao = { maps: { load } };
    script?.dispatchEvent(new Event("load"));
    await expect(first).resolves.toBeUndefined();
    expect(load).toHaveBeenCalledOnce();
  });

  it("스크립트를 못 받으면 거절하고, 다음 호출이 다시 시도한다", async () => {
    const failed = loadKakaoSdk("key");
    scripts()[0]?.dispatchEvent(new Event("error"));
    await expect(failed).rejects.toThrow("불러오지 못했다");
    expect(scripts()).toHaveLength(0);

    const retry = loadKakaoSdk("key");
    expect(retry).not.toBe(failed);
    expect(scripts()).toHaveLength(1);
    (globalThis as { kakao?: unknown }).kakao = {
      maps: { load: (callback: () => void) => callback() },
    };
    scripts()[0]?.dispatchEvent(new Event("load"));
    await expect(retry).resolves.toBeUndefined();
  });

  it("이미 SDK가 있으면 스크립트를 넣지 않는다", async () => {
    (globalThis as { kakao?: unknown }).kakao = {
      maps: { load: (callback: () => void) => callback() },
    };
    await expect(loadKakaoSdk("key")).resolves.toBeUndefined();
    expect(scripts()).toHaveLength(0);
  });
});
