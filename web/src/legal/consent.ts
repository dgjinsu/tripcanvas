import type { Consent } from "../api/endpoints";
import { PRIVACY_VERSION, TERMS_VERSION } from "./siteInfo";

// 카카오로 로그인한 사람의 약관 동의(결정 0093). 화면이 보여 준 판을 보내고, 바뀐 문서를 표시한다.

/** 동의할 때 보내는 판. 이 화면이 보여 주는 글의 판이다 */
export const CURRENT_VERSIONS = {
  termsVersion: TERMS_VERSION,
  privacyVersion: PRIVACY_VERSION,
} as const;

/** 지난 동의 뒤로 바뀐 문서. 동의한 적이 없으면 둘 다 false다. 처음 동의하는 것이라 바뀐 것이 없다 */
export function changedSince(consent: Consent | null): {
  terms: boolean;
  privacy: boolean;
} {
  if (consent === null) {
    return { terms: false, privacy: false };
  }
  return {
    terms: consent.termsVersion !== TERMS_VERSION,
    privacy: consent.privacyVersion !== PRIVACY_VERSION,
  };
}

/** 동의한 시각을 이 기기의 날짜로 `2026년 12월 21일`처럼 쓴다 */
export function agreedDateText(agreedAt: string): string {
  const date = new Date(agreedAt);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return `${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일`;
}

/** 계정 화면의 `약관 동의` 칸. 동의한 날이거나, 동의한 적이 없으면 그렇게 쓴다 */
export function consentText(consent: Consent | null): string {
  return consent === null ? "하지 않았어요" : agreedDateText(consent.agreedAt);
}
