// 약관, 개인정보 처리방침, 도움말에 들어가는 운영자 값(결정 0090).
// 코드가 알 수 없는 값이라 빌드할 때 VITE_ 변수로 받는다. 값이 없으면 화면이 그 줄을 숨긴다.

/**
 * 이용약관과 개인정보 처리방침의 판. 시행일이다(결정 0093). 글을 바꾸면 같이 고친다.
 * API 서버의 `account/LegalVersions.java`도 같은 값으로 바꾼다. 다르면 동의가 409로 막힌다.
 * 바꾸면 카카오로 로그인한 사람 모두가 다음에 다시 동의한다.
 */
export const TERMS_VERSION = "2026-12-21";
export const PRIVACY_VERSION = "2026-12-21";

/** `2026-12-21`을 `2026년 12월 21일`로 쓴다. 판과 동의한 날을 보여 줄 때 쓴다 */
export function koreanDate(isoDate: string): string {
  const [year, month, day] = isoDate.slice(0, 10).split("-").map(Number);
  return `${year}년 ${month}월 ${day}일`;
}

/** 이용약관과 개인정보 처리방침의 시행일. 위의 판에서 만든다 */
export const TERMS_EFFECTIVE_DATE = koreanDate(TERMS_VERSION);
export const PRIVACY_EFFECTIVE_DATE = koreanDate(PRIVACY_VERSION);

/** 화면이 보여 주는 값. 없으면 null이다 */
export interface SiteInfo {
  /** 운영자이자 개인정보 보호책임자 이름 */
  operator: string | null;
  /** 문의 메일 */
  email: string | null;
  /** 서버 호스팅 업체. 위치를 함께 적어도 된다 */
  hosting: string | null;
}

const TEXT_MAX = 100;

// mailto: 주소에 들어간다. 공백, 꺾쇠, 따옴표, 물음표처럼 주소를 바꾸는 글자는 받지 않는다.
const EMAIL = /^[^\s@<>"'?&#/\\]+@[^\s@<>"'?&#/\\]+\.[^\s@<>"'?&#/\\]+$/;

function text(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed === "" || trimmed.length > TEXT_MAX) {
    return null;
  }
  return trimmed;
}

/** 빌드 값에서 운영자 값을 읽는다. 비었거나 너무 길거나 메일 모양이 아니면 null이다 */
export function readSiteInfo(env: Record<string, unknown>): SiteInfo {
  const email = text(env.VITE_CONTACT_EMAIL);
  return {
    operator: text(env.VITE_OPERATOR_NAME),
    email: email !== null && EMAIL.test(email) ? email : null,
    hosting: text(env.VITE_HOSTING_PROVIDER),
  };
}

export const SITE_INFO: SiteInfo = readSiteInfo(import.meta.env);
