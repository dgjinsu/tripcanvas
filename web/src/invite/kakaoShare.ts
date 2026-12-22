// 카카오톡 공유(결정 0107). 카카오 JavaScript SDK를 한 번만 불러와 지도와 같은 JavaScript 키로 시작한다.
// 지도 SDK(map/loadKakaoSdk.ts)와는 다른 스크립트다. 해외 여행처럼 지도 SDK가 없어도 따로 불러온다.

import { useEffect, useState } from "react";

/** SDK 판을 올리면 SRI도 새로 구한다. 카카오 문서의 다운로드 페이지나 받은 파일의 sha384로 구한다 */
export const KAKAO_SDK_URL =
  "https://t1.kakaocdn.net/kakao_js_sdk/2.8.5/kakao.min.js";
export const KAKAO_SDK_INTEGRITY =
  "sha384-v6JKY3z4FUkWq21oZDHZe74YvuPk/WUrVLrDHTBojHXClOSa3iXy7sCXPY1jkFbj";

/** 카카오톡 텍스트 메시지(기본 템플릿). 우리가 쓰는 값만 적는다 */
export interface KakaoTextMessage {
  objectType: "text";
  text: string;
  link: { webUrl: string; mobileWebUrl: string };
  buttonTitle: string;
}

/** 시작한 SDK. 우리가 쓰는 것만 적는다 */
export interface KakaoSdk {
  init(appKey: string): void;
  isInitialized(): boolean;
  Share: { sendDefault(message: KakaoTextMessage): void };
}

/** 막 뜬 SDK. 2.x는 `Kakao.init`을 불러야 `Kakao.Share`를 붙인다 */
type LoadedSdk = Omit<KakaoSdk, "Share"> & Partial<Pick<KakaoSdk, "Share">>;

interface KakaoGlobal {
  Kakao?: LoadedSdk;
}

function sdkGlobal(): LoadedSdk | undefined {
  const sdk = (globalThis as KakaoGlobal).Kakao;
  return typeof sdk?.init === "function" ? sdk : undefined;
}

function hasShare(sdk: LoadedSdk): sdk is KakaoSdk {
  return typeof sdk.Share?.sendDefault === "function";
}

/** 아직 시작하지 않았으면 키로 시작한다. 그래도 공유 기능이 없으면 던진다 */
function ready(sdk: LoadedSdk, appKey: string): KakaoSdk {
  if (!sdk.isInitialized()) {
    sdk.init(appKey);
  }
  if (!hasShare(sdk)) {
    throw new Error("카카오 SDK가 Kakao.Share를 내놓지 않았다");
  }
  return sdk;
}

/** 스크립트를 받는 중인 약속. 끝나면 비운다. 다음부터는 떠 있는 SDK를 바로 쓴다 */
let pending: Promise<KakaoSdk> | null = null;

/** SDK를 불러와 키로 시작한다. 실패하면 다음 호출이 다시 시도한다 */
export function loadKakaoShare(appKey: string | undefined): Promise<KakaoSdk> {
  if (!appKey) {
    return Promise.reject(new Error("VITE_KAKAO_JS_KEY가 비어 있다"));
  }
  const loaded = sdkGlobal();
  if (loaded) {
    return Promise.resolve().then(() => ready(loaded, appKey));
  }
  pending ??= new Promise<KakaoSdk>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = KAKAO_SDK_URL;
    script.integrity = KAKAO_SDK_INTEGRITY;
    script.crossOrigin = "anonymous";
    script.async = true;
    script.onload = () => {
      try {
        const sdk = sdkGlobal();
        if (!sdk) {
          throw new Error("카카오 SDK가 Kakao를 내놓지 않았다");
        }
        resolve(ready(sdk, appKey));
      } catch (error) {
        script.remove();
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    };
    script.onerror = () => {
      script.remove();
      reject(new Error("카카오 SDK를 불러오지 못했다"));
    };
    document.head.appendChild(script);
  }).finally(() => {
    pending = null;
  });
  return pending;
}

/** 카카오톡으로 초대 링크를 보낸다. 데스크톱은 공유 창을 열고, 휴대폰은 카카오톡을 연다. 실패하면 던진다 */
export function sendKakaoInvite(sdk: KakaoSdk, text: string, url: string) {
  sdk.Share.sendDefault({
    objectType: "text",
    text,
    link: { webUrl: url, mobileWebUrl: url },
    buttonTitle: "여행 열기",
  });
}

/**
 * `enabled`일 때 SDK를 불러온다. 다 불러오면 SDK를, 키가 없거나 실패하면 계속 null을 준다.
 * 단추를 누를 때 불러오면 기다린 뒤 여는 창이 팝업 차단에 걸려서 미리 불러온다.
 */
export function useKakaoShare(enabled: boolean): KakaoSdk | null {
  const appKey = import.meta.env.VITE_KAKAO_JS_KEY as string | undefined;
  const [sdk, setSdk] = useState<KakaoSdk | null>(null);
  useEffect(() => {
    if (!enabled || !appKey) {
      return;
    }
    let alive = true;
    loadKakaoShare(appKey).then(
      (loaded) => {
        if (alive) {
          setSdk(loaded);
        }
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [enabled, appKey]);
  return enabled && appKey ? sdk : null;
}
