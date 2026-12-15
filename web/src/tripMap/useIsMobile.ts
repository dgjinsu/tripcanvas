import { useSyncExternalStore } from "react";
import { MOBILE_QUERY } from "./mobileSheet";

function subscribe(listener: () => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) {
    return () => undefined;
  }
  const query = window.matchMedia(MOBILE_QUERY);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

function getSnapshot(): boolean {
  // jsdom처럼 matchMedia가 없으면 넓은 화면으로 본다.
  return typeof window !== "undefined" && !!window.matchMedia
    ? window.matchMedia(MOBILE_QUERY).matches
    : false;
}

/** 휴대폰 배치인지(F-10). 배치는 CSS가 하고, 이 값은 휴대폰에서만 다르게 할 동작을 고른다 */
export function useIsMobile(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, () => false);
}
