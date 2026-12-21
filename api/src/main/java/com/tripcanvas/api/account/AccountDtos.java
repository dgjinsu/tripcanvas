package com.tripcanvas.api.account;

import jakarta.validation.constraints.NotBlank;
import java.time.Instant;

/** 로그인한 사람과 약관 동의의 요청·응답 모양. docs/architecture.md 'M2: 로그인, 여행, 초대'를 따른다. */
final class AccountDtos {

    private AccountDtos() {
    }

    /**
     * {@code GET /api/me}와 {@code POST /api/me/consent}의 응답.
     *
     * @param consent 마지막에 동의한 판과 시각. 동의한 적이 없으면 {@code null}이다
     * @param consentRequired 지금 판에 동의하지 않았으면 {@code true}다. 그동안 카카오 계정 API는 403이다
     */
    record MeResponse(String nickname, ConsentResponse consent, boolean consentRequired) {
    }

    record ConsentResponse(String termsVersion, String privacyVersion, Instant agreedAt) {

        static ConsentResponse from(TermsConsents.Consent consent) {
            return new ConsentResponse(consent.termsVersion(), consent.privacyVersion(), consent.agreedAt());
        }
    }

    /** 화면이 보여 준 판. 지금 판과 다르면 409 {@code CONSENT_OUTDATED}다. */
    record ConsentRequest(@NotBlank String termsVersion, @NotBlank String privacyVersion) {
    }
}
