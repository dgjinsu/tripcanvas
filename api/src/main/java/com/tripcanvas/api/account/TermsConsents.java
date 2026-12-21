package com.tripcanvas.api.account;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Optional;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

/**
 * 약관 동의 기록({@code terms_consent}, V14, 결정 0093). 엔티티 없이 SQL로 다룬다.
 *
 * <p>사람마다 한 줄이고, 마지막에 동의한 판과 시각만 둔다. 동의하지 않은 사람은 줄이 없다.
 */
@Component
class TermsConsents {

    /** 마지막에 동의한 판과 시각. */
    record Consent(String termsVersion, String privacyVersion, Instant agreedAt) {

        /** 지금 판에 동의했다. 하나라도 다르면 다시 동의해야 한다. */
        boolean isCurrent() {
            return LegalVersions.TERMS.equals(termsVersion) && LegalVersions.PRIVACY.equals(privacyVersion);
        }
    }

    private final JdbcClient jdbc;

    TermsConsents(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Transactional(readOnly = true)
    Optional<Consent> find(long kakaoAccountId) {
        return jdbc.sql("""
                        select terms_version, privacy_version, agreed_at
                          from terms_consent
                         where kakao_account_id = ?
                        """)
                .param(kakaoAccountId)
                .query((rs, row) -> new Consent(rs.getString("terms_version"), rs.getString("privacy_version"),
                        rs.getObject("agreed_at", OffsetDateTime.class).toInstant()))
                .optional();
    }

    /** 지금 판에 동의했으면 {@code true}다. 세션 API마다 부른다. */
    boolean isCurrent(long kakaoAccountId) {
        return find(kakaoAccountId).map(Consent::isCurrent).orElse(false);
    }

    /** 지금 판에 동의했다고 적는다. 전에 동의한 줄이 있으면 판과 시각을 바꾼다. */
    @Transactional
    Consent agree(long kakaoAccountId) {
        return jdbc.sql("""
                        insert into terms_consent (kakao_account_id, terms_version, privacy_version)
                        values (:id, :terms, :privacy)
                        on conflict (kakao_account_id) do update
                           set terms_version = excluded.terms_version,
                               privacy_version = excluded.privacy_version,
                               agreed_at = now()
                        returning terms_version, privacy_version, agreed_at
                        """)
                .param("id", kakaoAccountId)
                .param("terms", LegalVersions.TERMS)
                .param("privacy", LegalVersions.PRIVACY)
                .query((rs, row) -> new Consent(rs.getString("terms_version"), rs.getString("privacy_version"),
                        rs.getObject("agreed_at", OffsetDateTime.class).toInstant()))
                .single();
    }

    /** 탈퇴할 때 지운다. 탈퇴하는 트랜잭션 안에서 부른다. */
    void delete(long kakaoAccountId) {
        jdbc.sql("delete from terms_consent where kakao_account_id = ?").param(kakaoAccountId).update();
    }
}
