package com.tripcanvas.api.trip;

import static com.tripcanvas.api.TestSupport.body;
import static com.tripcanvas.api.TestSupport.kakaoLogin;
import static com.tripcanvas.api.TestSupport.newKakaoId;
import static com.tripcanvas.api.TestSupport.newcomerLogin;
import static com.tripcanvas.api.TestSupport.read;
import static com.tripcanvas.api.TestSupport.readUuid;
import static com.tripcanvas.api.TestSupport.xsrf;
import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.tripcanvas.api.ApiIntegrationTest;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** 여행 보관과 되돌리기(결정 0108). 만든 사람의 세션으로 부른다. */
@ApiIntegrationTest
class TripArchiveApiTest {

    @Autowired
    MockMvcTester mvc;

    @Autowired
    JdbcTemplate jdbc;

    long owner;
    UUID tripId;
    String ownerToken;
    String guestToken;

    @BeforeEach
    void createTrip() {
        owner = newKakaoId();
        MvcTestResult created = create(owner, "부산 2박 3일");
        tripId = readUuid(created, "$.trip.id");
        ownerToken = read(created, "$.participantToken");
        String editCode = read(mvc.get().uri("/api/trips/{id}/invites", tripId)
                .with(kakaoLogin(owner, "진수")).exchange(), "$.edit");
        guestToken = read(mvc.post().uri("/api/invites/{code}/join", editCode)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"nickname\": \"민지\", \"color\": \"#DB2777\"}").exchange(), "$.participantToken");
    }

    @Test
    @DisplayName("PUT /api/trips/{id}/archive: 보관한 시각을 적고 여행을 돌려준다. 목록과 참여자의 여행 정보에도 나온다")
    void archive() {
        Instant before = Instant.now().minusSeconds(1);

        MvcTestResult result = archive(owner);

        assertThat(result).hasStatusOk();
        assertThat(read(result, "$.id")).isEqualTo(tripId.toString());
        assertThat(read(result, "$.title")).isEqualTo("부산 2박 3일");
        String archivedAt = read(result, "$.archivedAt");
        assertThat(Instant.parse(archivedAt)).isAfter(before).isBefore(Instant.now().plusSeconds(1));
        assertThat(jdbc.queryForObject("select archived_at is not null from trip where id = ?", Boolean.class, tripId))
                .isTrue();

        // 내 여행 목록, 만든 사람과 손님의 여행 정보가 같은 시각을 준다.
        List<String> listed = JsonPath.read(body(list(owner)), "$[?(@.id == '" + tripId + "')].archivedAt");
        assertThat(listed).containsExactly(archivedAt);
        assertThat(getTrip(ownerToken)).hasStatusOk().bodyJson().extractingPath("$.archivedAt").isEqualTo(archivedAt);
        assertThat(getTrip(guestToken)).hasStatusOk().bodyJson().extractingPath("$.archivedAt").isEqualTo(archivedAt);
    }

    @Test
    @DisplayName("이미 보관한 여행을 또 보관해도 처음 보관한 시각 그대로다")
    void archiveTwiceKeepsFirstTime() {
        String first = read(archive(owner), "$.archivedAt");

        assertThat(archive(owner)).hasStatusOk().bodyJson().extractingPath("$.archivedAt").isEqualTo(first);
        assertThat(getTrip(ownerToken)).bodyJson().extractingPath("$.archivedAt").isEqualTo(first);
    }

    @Test
    @DisplayName("DELETE /api/trips/{id}/archive: 보관을 되돌리면 archivedAt이 없어진다. 보관하지 않은 여행이어도 200이다")
    void unarchive() {
        assertThat(archive(owner)).hasStatusOk();

        MvcTestResult result = unarchive(owner);

        assertThat(result).hasStatusOk().bodyJson().isStrictlyEqualTo("""
                {"id": "%s", "title": "부산 2박 3일", "startDate": "2027-03-14", "endDate": "2027-03-16",
                 "region": "부산", "country": "KR", "timeZone": null}
                """.formatted(tripId));
        assertThat(getTrip(guestToken)).hasStatusOk().bodyJson().doesNotHavePath("$.archivedAt");
        assertThat(JsonPath.<List<Object>>read(body(list(owner)), "$[?(@.id == '" + tripId + "')].archivedAt"))
                .isEmpty();
        assertThat(jdbc.queryForObject("select archived_at is null from trip where id = ?", Boolean.class, tripId))
                .isTrue();

        assertThat(unarchive(owner)).hasStatusOk().bodyJson().doesNotHavePath("$.archivedAt");
    }

    @Test
    @DisplayName("보관하지 않은 여행은 archivedAt이 없다")
    void notArchivedHasNoField() {
        assertThat(getTrip(ownerToken)).hasStatusOk().bodyJson().doesNotHavePath("$.archivedAt");
        assertThat(JsonPath.<List<Object>>read(body(list(owner)), "$[*].archivedAt")).isEmpty();
    }

    @Test
    @DisplayName("보관한 여행도 그대로 고치고, 참여자는 그대로 들어온다")
    void archivedTripStaysEditable() {
        String archivedAt = read(archive(owner), "$.archivedAt");

        MvcTestResult updated = mvc.put().uri("/api/trips/{id}", tripId)
                .header("Authorization", "Bearer " + guestToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"title": "부산 3박 4일", "startDate": "2027-03-14", "endDate": "2027-03-17", "region": "부산"}
                        """)
                .exchange();

        assertThat(updated).hasStatusOk();
        assertThat(read(updated, "$.title")).isEqualTo("부산 3박 4일");
        assertThat(read(updated, "$.archivedAt")).isEqualTo(archivedAt);
        assertThat(mvc.get().uri("/api/trips/{id}/participants", tripId)
                .header("Authorization", "Bearer " + guestToken)).hasStatusOk();
    }

    @Test
    @DisplayName("보관한 여행도 여행 수 상한에 센다. 지워야 다시 만든다")
    void archivedTripsCountTowardLimit() {
        long me = newKakaoId();
        UUID first = readUuid(create(me, "첫 여행"), "$.trip.id");
        for (int i = 1; i < ApiIntegrationTest.TRIPS_PER_OWNER; i++) {
            assertThat(create(me, "여행 " + i)).hasStatus(HttpStatus.CREATED);
        }
        assertThat(mvc.put().uri("/api/trips/{id}/archive", first).with(kakaoLogin(me, "진수")).with(xsrf()))
                .hasStatusOk();

        assertThat(create(me, "넘는 여행")).hasStatus(HttpStatus.CONFLICT)
                .bodyJson().extractingPath("$.code").isEqualTo("TRIP_LIMIT_EXCEEDED");

        assertThat(mvc.delete().uri("/api/trips/{id}", first).with(kakaoLogin(me, "진수")).with(xsrf()))
                .hasStatus(HttpStatus.NO_CONTENT);
        assertThat(create(me, "자리가 난 여행")).hasStatus(HttpStatus.CREATED);
    }

    @Test
    @DisplayName("남의 여행은 403, 없는 여행은 404, CSRF가 없으면 403, 토큰이나 로그인이 없으면 401, 약관 동의 전이면 403")
    void rejects() {
        long stranger = newKakaoId();
        assertThat(archive(stranger)).hasStatus(HttpStatus.FORBIDDEN)
                .bodyJson().extractingPath("$.code").isEqualTo("FORBIDDEN");
        assertThat(unarchive(stranger)).hasStatus(HttpStatus.FORBIDDEN);

        UUID missing = UUID.randomUUID();
        assertThat(mvc.put().uri("/api/trips/{id}/archive", missing).with(kakaoLogin(owner, "진수")).with(xsrf()))
                .hasStatus(HttpStatus.NOT_FOUND).bodyJson().extractingPath("$.code").isEqualTo("NOT_FOUND");

        assertThat(mvc.put().uri("/api/trips/{id}/archive", tripId).with(kakaoLogin(owner, "진수")))
                .hasStatus(HttpStatus.FORBIDDEN);
        assertThat(mvc.delete().uri("/api/trips/{id}/archive", tripId).with(kakaoLogin(owner, "진수")))
                .hasStatus(HttpStatus.FORBIDDEN);

        // 참여자 토큰으로는 부를 수 없다(세션 체인이라 401).
        assertThat(mvc.put().uri("/api/trips/{id}/archive", tripId).header("Authorization", "Bearer " + ownerToken)
                .with(xsrf())).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.put().uri("/api/trips/{id}/archive", tripId).with(xsrf()))
                .hasStatus(HttpStatus.UNAUTHORIZED);

        // 약관에 동의하지 않은 사람은 막힌다(결정 0093).
        jdbc.update("delete from terms_consent where kakao_account_id = ?", owner);
        assertThat(mvc.put().uri("/api/trips/{id}/archive", tripId).with(newcomerLogin(owner, "진수")).with(xsrf()))
                .hasStatus(HttpStatus.FORBIDDEN).bodyJson().extractingPath("$.code").isEqualTo("CONSENT_REQUIRED");

        assertThat(jdbc.queryForObject("select archived_at is null from trip where id = ?", Boolean.class, tripId))
                .isTrue();
    }

    private MvcTestResult create(long kakaoId, String title) {
        return mvc.post().uri("/api/trips")
                .with(kakaoLogin(kakaoId, "진수"))
                .with(xsrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"title": "%s", "startDate": "2027-03-14", "endDate": "2027-03-16", "region": "부산"}
                        """.formatted(title))
                .exchange();
    }

    private MvcTestResult archive(long kakaoId) {
        return mvc.put().uri("/api/trips/{id}/archive", tripId).with(kakaoLogin(kakaoId, "진수")).with(xsrf())
                .exchange();
    }

    private MvcTestResult unarchive(long kakaoId) {
        return mvc.delete().uri("/api/trips/{id}/archive", tripId).with(kakaoLogin(kakaoId, "진수")).with(xsrf())
                .exchange();
    }

    private MvcTestResult list(long kakaoId) {
        return mvc.get().uri("/api/trips").with(kakaoLogin(kakaoId, "진수")).exchange();
    }

    private MvcTestResult getTrip(String token) {
        return mvc.get().uri("/api/trips/{id}", tripId).header("Authorization", "Bearer " + token).exchange();
    }
}
