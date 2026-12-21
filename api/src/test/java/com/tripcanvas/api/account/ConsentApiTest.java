package com.tripcanvas.api.account;

import static com.tripcanvas.api.TestSupport.kakaoLogin;
import static com.tripcanvas.api.TestSupport.newKakaoId;
import static com.tripcanvas.api.TestSupport.newcomerLogin;
import static com.tripcanvas.api.TestSupport.read;
import static com.tripcanvas.api.TestSupport.readUuid;
import static com.tripcanvas.api.TestSupport.xsrf;
import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.FakeKakaoLocalServer;
import com.tripcanvas.api.TestSupport;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** 약관 동의 {@code GET /api/me}, {@code POST /api/me/consent}와 동의 전에 막는 API(결정 0093). */
@ApiIntegrationTest
class ConsentApiTest {

    private static final String TRIP_BODY = """
            {"title": "부산 2박 3일", "startDate": "2027-03-14", "endDate": "2027-03-16", "region": "부산"}""";

    private static final String CURRENT = """
            {"termsVersion": "%s", "privacyVersion": "%s"}""".formatted(LegalVersions.TERMS, LegalVersions.PRIVACY);

    @Autowired
    MockMvcTester mvc;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    FakeKakaoLocalServer kakao;

    long person;

    @BeforeEach
    void setUp() {
        kakao.reset();
        person = newKakaoId();
    }

    @AfterEach
    void tearDown() {
        kakao.reset();
    }

    @Test
    @DisplayName("처음 로그인한 사람은 동의한 기록이 없고 동의가 필요하다")
    void newcomerNeedsConsent() {
        MvcTestResult me = mvc.get().uri("/api/me").with(newcomerLogin(person, "지우")).exchange();

        assertThat(me).hasStatusOk();
        assertThat(read(me, "$.nickname")).isEqualTo("지우");
        assertThat((Object) JsonPath.read(TestSupport.body(me), "$.consent")).isNull();
        assertThat((Boolean) JsonPath.read(TestSupport.body(me), "$.consentRequired")).isTrue();
        assertThat(consentRows(person)).isZero();
    }

    @Test
    @DisplayName("동의하기 전에는 여행을 만들지 못한다. 403 CONSENT_REQUIRED이고 여행도 동의 기록도 생기지 않는다")
    void blocksBeforeConsent() {
        MvcTestResult created = mvc.post().uri("/api/trips").with(newcomerLogin(person, "지우")).with(xsrf())
                .contentType(MediaType.APPLICATION_JSON).content(TRIP_BODY).exchange();

        assertThat(created).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(read(created, "$.code")).isEqualTo("CONSENT_REQUIRED");
        assertThat(ownedTrips(person)).isZero();
        assertThat(consentRows(person)).isZero();
    }

    @Test
    @DisplayName("동의하기 전에도 내 여행 목록은 본다. 탈퇴하기 전에 지워질 여행을 본다")
    void listsTripsBeforeConsent() {
        MvcTestResult trips = mvc.get().uri("/api/trips").with(newcomerLogin(person, "지우")).exchange();

        assertThat(trips).hasStatusOk();
        assertThat(TestSupport.body(trips)).isEqualTo("[]");
    }

    @Test
    @DisplayName("지금 판에 동의하면 판과 시각을 적고 바로 여행을 만든다")
    void agreeThenCreateTrip() {
        Instant before = Instant.now().minusSeconds(5);

        MvcTestResult agreed = agree(person, CURRENT);

        assertThat(agreed).hasStatusOk();
        assertThat(read(agreed, "$.nickname")).isEqualTo("지우");
        assertThat(read(agreed, "$.consent.termsVersion")).isEqualTo(LegalVersions.TERMS);
        assertThat(read(agreed, "$.consent.privacyVersion")).isEqualTo(LegalVersions.PRIVACY);
        assertThat(Instant.parse(read(agreed, "$.consent.agreedAt"))).isAfter(before);
        assertThat((Boolean) JsonPath.read(TestSupport.body(agreed), "$.consentRequired")).isFalse();
        assertThat(consentRows(person)).isOne();

        MvcTestResult me = mvc.get().uri("/api/me").with(newcomerLogin(person, "지우")).exchange();
        assertThat((Boolean) JsonPath.read(TestSupport.body(me), "$.consentRequired")).isFalse();
        assertThat(mvc.post().uri("/api/trips").with(newcomerLogin(person, "지우")).with(xsrf())
                .contentType(MediaType.APPLICATION_JSON).content(TRIP_BODY)).hasStatus(HttpStatus.CREATED);
    }

    @Test
    @DisplayName("화면이 보여 준 판이 지금 판과 다르면 409 CONSENT_OUTDATED이고 적지 않는다")
    void rejectsOtherVersion() {
        MvcTestResult oldTerms = agree(person,
                "{\"termsVersion\": \"2020-01-01\", \"privacyVersion\": \"%s\"}".formatted(LegalVersions.PRIVACY));
        MvcTestResult oldPrivacy = agree(person,
                "{\"termsVersion\": \"%s\", \"privacyVersion\": \"2020-01-01\"}".formatted(LegalVersions.TERMS));

        assertThat(oldTerms).hasStatus(HttpStatus.CONFLICT);
        assertThat(read(oldTerms, "$.code")).isEqualTo("CONSENT_OUTDATED");
        assertThat(oldPrivacy).hasStatus(HttpStatus.CONFLICT);
        assertThat(consentRows(person)).isZero();
    }

    @Test
    @DisplayName("판을 빼고 보내면 400 VALIDATION이다")
    void requiresVersions() {
        MvcTestResult empty = agree(person, "{}");
        MvcTestResult blank = agree(person, "{\"termsVersion\": \" \", \"privacyVersion\": \"%s\"}"
                .formatted(LegalVersions.PRIVACY));

        assertThat(empty).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(read(empty, "$.code")).isEqualTo("VALIDATION");
        assertThat(blank).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(consentRows(person)).isZero();
    }

    @Test
    @DisplayName("동의는 로그인과 CSRF 헤더가 있어야 한다. 아니면 적지 않는다")
    void agreeNeedsSessionAndCsrf() {
        assertThat(mvc.post().uri("/api/me/consent").with(xsrf())
                .contentType(MediaType.APPLICATION_JSON).content(CURRENT)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.post().uri("/api/me/consent").with(newcomerLogin(person, "지우"))
                .contentType(MediaType.APPLICATION_JSON).content(CURRENT)).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(consentRows(person)).isZero();
    }

    @Test
    @DisplayName("예전 판에 동의한 사람은 다시 동의할 때까지 막힌다. 만들어 둔 여행의 참여자 토큰은 그대로 쓴다")
    void oldVersionNeedsConsentAgain() {
        MvcTestResult created = mvc.post().uri("/api/trips").with(kakaoLogin(person, "지우")).with(xsrf())
                .contentType(MediaType.APPLICATION_JSON).content(TRIP_BODY).exchange();
        assertThat(created).hasStatus(HttpStatus.CREATED);
        UUID tripId = readUuid(created, "$.trip.id");
        String ownerToken = read(created, "$.participantToken");
        OffsetDateTime longAgo = OffsetDateTime.parse("2026-01-01T00:00:00Z");
        jdbc.sql("update terms_consent set terms_version = '2026-01-01', agreed_at = ? where kakao_account_id = ?")
                .params(longAgo, person).update();

        MvcTestResult me = mvc.get().uri("/api/me").with(newcomerLogin(person, "지우")).exchange();
        assertThat((Boolean) JsonPath.read(TestSupport.body(me), "$.consentRequired")).isTrue();
        assertThat(read(me, "$.consent.termsVersion")).isEqualTo("2026-01-01");
        MvcTestResult reissue = mvc.post().uri("/api/trips/{id}/token", tripId)
                .with(newcomerLogin(person, "지우")).with(xsrf()).exchange();
        assertThat(reissue).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(read(reissue, "$.code")).isEqualTo("CONSENT_REQUIRED");
        assertThat(mvc.get().uri("/api/trips/{id}", tripId).header("Authorization", "Bearer " + ownerToken))
                .hasStatusOk();

        assertThat(agree(person, CURRENT)).hasStatusOk();

        assertThat(consentRows(person)).isOne();
        assertThat(jdbc.sql("select terms_version from terms_consent where kakao_account_id = ?").param(person)
                .query(String.class).single()).isEqualTo(LegalVersions.TERMS);
        assertThat(jdbc.sql("select agreed_at from terms_consent where kakao_account_id = ?").param(person)
                .query(OffsetDateTime.class).single()).isAfter(longAgo);
        assertThat(mvc.post().uri("/api/trips/{id}/token", tripId).with(newcomerLogin(person, "지우")).with(xsrf()))
                .hasStatusOk();
    }

    @Test
    @DisplayName("동의하지 않은 사람도 로그인 세션을 실은 채로 초대 링크에 손님으로 들어간다")
    void inviteStillOpenBeforeConsent() {
        long owner = newKakaoId();
        UUID tripId = readUuid(mvc.post().uri("/api/trips").with(kakaoLogin(owner, "진수")).with(xsrf())
                .contentType(MediaType.APPLICATION_JSON).content(TRIP_BODY).exchange(), "$.trip.id");
        String code = read(mvc.get().uri("/api/trips/{id}/invites", tripId).with(kakaoLogin(owner, "진수"))
                .exchange(), "$.edit");

        assertThat(mvc.get().uri("/api/invites/{code}", code).with(newcomerLogin(person, "지우"))).hasStatusOk();
        assertThat(mvc.post().uri("/api/invites/{code}/join", code).with(newcomerLogin(person, "지우"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"nickname\": \"지우\", \"color\": \"#DB2777\"}")).hasStatusOk();
        assertThat(consentRows(person)).isZero();
    }

    @Test
    @DisplayName("동의하지 않은 사람도 탈퇴한다. 동의한 사람이 탈퇴하면 동의 기록을 지운다")
    void withdrawDeletesConsent() {
        long undecided = newKakaoId();
        kakao.reply(KakaoUnlink.UNLINK_PATH, 200, "{\"id\": 1}");
        assertThat(agree(person, CURRENT)).hasStatusOk();

        assertThat(mvc.delete().uri("/api/me").with(newcomerLogin(undecided, "민지")).with(xsrf()))
                .hasStatus(HttpStatus.NO_CONTENT);
        assertThat(mvc.delete().uri("/api/me").with(newcomerLogin(person, "지우")).with(xsrf()))
                .hasStatus(HttpStatus.NO_CONTENT);

        assertThat(consentRows(person)).isZero();
        assertThat(consentRows(undecided)).isZero();
    }

    // --- 도우미 ---

    private MvcTestResult agree(long kakaoId, String body) {
        return mvc.post().uri("/api/me/consent").with(newcomerLogin(kakaoId, "지우")).with(xsrf())
                .contentType(MediaType.APPLICATION_JSON).content(body).exchange();
    }

    private long consentRows(long kakaoId) {
        return jdbc.sql("select count(*) from terms_consent where kakao_account_id = ?").param(kakaoId)
                .query(Long.class).single();
    }

    private long ownedTrips(long kakaoId) {
        return jdbc.sql("select count(*) from participant where kakao_account_id = ?").param(kakaoId)
                .query(Long.class).single();
    }
}
