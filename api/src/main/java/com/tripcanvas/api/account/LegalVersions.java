package com.tripcanvas.api.account;

/**
 * 지금 쓰는 이용약관과 개인정보 처리방침의 판(결정 0093). 판은 시행일이다.
 *
 * <p>글은 화면 코드에 있다. 약관이나 처리방침을 바꾸면 {@code web/src/legal/siteInfo.ts}의
 * {@code TERMS_VERSION}, {@code PRIVACY_VERSION}과 이 값을 같은 PR에서 함께 바꾼다.
 * 화면 시험({@code legalVersions.test.ts})이 두 값이 같은지 본다.
 *
 * <p>판이 바뀌면 전에 동의한 사람도 다시 동의해야 세션 API를 쓴다.
 */
public final class LegalVersions {

    public static final String TERMS = "2026-12-21";

    public static final String PRIVACY = "2026-12-22";

    private LegalVersions() {
    }
}
