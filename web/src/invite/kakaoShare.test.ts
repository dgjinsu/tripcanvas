// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KakaoSdk } from "./kakaoShare";

type Module = typeof import("./kakaoShare");

/** 가짜 SDK. 진짜처럼 init을 불러야 Share가 붙는다. 시작한 키와 보낸 메시지를 모은다 */
function fakeSdk(): KakaoSdk & { sent: unknown[]; inits: string[] } {
  const sent: unknown[] = [];
  const inits: string[] = [];
  const share = { sendDefault: (message: unknown) => void sent.push(message) };
  const sdk = {
    sent,
    inits,
    init: (appKey: string) => {
      inits.push(appKey);
      Object.assign(sdk, { Share: share });
    },
    isInitialized: () => inits.length > 0,
  };
  return sdk as KakaoSdk & { sent: unknown[]; inits: string[] };
}

function sdkScript(): HTMLScriptElement | null {
  return document.head.querySelector<HTMLScriptElement>(
    'script[src*="kakao_js_sdk"]',
  );
}

let load: Module;

beforeEach(async () => {
  // 불러오기 약속을 테스트마다 새로 시작한다.
  vi.resetModules();
  load = await import("./kakaoShare");
});

afterEach(() => {
  delete (globalThis as { Kakao?: unknown }).Kakao;
  sdkScript()?.remove();
});

describe("카카오톡 공유 SDK 불러오기", () => {
  it("키가 없으면 불러오지 않고 거절한다", async () => {
    await expect(load.loadKakaoShare(undefined)).rejects.toThrow();
    await expect(load.loadKakaoShare("")).rejects.toThrow();
    expect(sdkScript()).toBeNull();
  });

  it("SRI를 붙인 스크립트를 한 번만 넣고, 뜨면 키로 한 번 시작한다", async () => {
    const first = load.loadKakaoShare("js-key");
    const second = load.loadKakaoShare("js-key");
    const script = sdkScript();
    expect(script?.src).toBe(load.KAKAO_SDK_URL);
    expect(script?.integrity).toBe(load.KAKAO_SDK_INTEGRITY);
    expect(script?.crossOrigin).toBe("anonymous");
    expect(
      document.head.querySelectorAll('script[src*="kakao_js_sdk"]'),
    ).toHaveLength(1);

    const sdk = fakeSdk();
    (globalThis as { Kakao?: unknown }).Kakao = sdk;
    script?.onload?.(new Event("load"));
    expect(await first).toBe(sdk);
    expect(await second).toBe(sdk);
    expect(sdk.inits).toEqual(["js-key"]);
  });

  it("이미 떠 있고 시작했으면 스크립트를 넣지 않고 다시 시작하지 않는다", async () => {
    const sdk = fakeSdk();
    sdk.init("js-key");
    (globalThis as { Kakao?: unknown }).Kakao = sdk;
    expect(await load.loadKakaoShare("js-key")).toBe(sdk);
    expect(sdkScript()).toBeNull();
    expect(sdk.inits).toEqual(["js-key"]);
  });

  it("시작해도 공유 기능이 없으면 거절하고 스크립트를 치운다", async () => {
    const failed = load.loadKakaoShare("js-key");
    (globalThis as { Kakao?: unknown }).Kakao = {
      init: () => undefined,
      isInitialized: () => true,
    };
    sdkScript()?.onload?.(new Event("load"));
    await expect(failed).rejects.toThrow("Kakao.Share");
    expect(sdkScript()).toBeNull();
  });

  it("못 불러오면 스크립트를 치우고 다음에 다시 시도한다", async () => {
    const failed = load.loadKakaoShare("js-key");
    sdkScript()?.onerror?.(new Event("error"));
    await expect(failed).rejects.toThrow("카카오 SDK를 불러오지 못했다");
    expect(sdkScript()).toBeNull();

    const retry = load.loadKakaoShare("js-key");
    expect(sdkScript()).not.toBeNull();
    const sdk = fakeSdk();
    (globalThis as { Kakao?: unknown }).Kakao = sdk;
    sdkScript()?.onload?.(new Event("load"));
    expect(await retry).toBe(sdk);
  });

  it("텍스트 메시지로 링크와 여행 열기 단추를 보낸다", () => {
    const sdk = fakeSdk();
    sdk.init("js-key");
    load.sendKakaoInvite(sdk, "초대해요", "https://x.example/join/a");
    expect(sdk.sent).toEqual([
      {
        objectType: "text",
        text: "초대해요",
        link: {
          webUrl: "https://x.example/join/a",
          mobileWebUrl: "https://x.example/join/a",
        },
        buttonTitle: "여행 열기",
      },
    ]);
  });
});
