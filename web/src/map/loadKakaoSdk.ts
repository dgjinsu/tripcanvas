// 카카오맵 JS SDK를 한 번만 불러온다. 실패하면 다음 호출이 다시 시도한다.
// 키는 JS 키(VITE_KAKAO_JS_KEY)다. REST 키는 브라우저에 두지 않는다.

const SDK_URL = "https://dapi.kakao.com/v2/maps/sdk.js";

let pending: Promise<void> | null = null;

interface KakaoGlobal {
  kakao?: { maps?: { load?: (callback: () => void) => void } };
}

function sdkLoader() {
  return (globalThis as KakaoGlobal).kakao?.maps?.load;
}

export function loadKakaoSdk(appKey: string | undefined): Promise<void> {
  if (!appKey) {
    return Promise.reject(new Error("VITE_KAKAO_JS_KEY가 비어 있다"));
  }
  pending ??= new Promise<void>((resolve, reject) => {
    const ready = sdkLoader();
    if (ready) {
      ready(() => resolve());
      return;
    }
    const script = document.createElement("script");
    // autoload=false: 스크립트를 받은 뒤 kakao.maps.load로 나머지를 불러온다.
    script.src = `${SDK_URL}?appkey=${encodeURIComponent(appKey)}&autoload=false`;
    script.async = true;
    script.onload = () => {
      const load = sdkLoader();
      if (load) {
        load(() => resolve());
      } else {
        script.remove();
        reject(new Error("카카오맵 SDK가 kakao.maps.load를 내놓지 않았다"));
      }
    };
    script.onerror = () => {
      script.remove();
      reject(new Error("카카오맵 SDK를 불러오지 못했다"));
    };
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    pending = null;
    throw error;
  });
  return pending;
}
