package com.tripcanvas.api.trip;

import static com.tripcanvas.api.TestSupport.body;
import static com.tripcanvas.api.TestSupport.kakaoLogin;
import static com.tripcanvas.api.TestSupport.kakaoUser;
import static com.tripcanvas.api.TestSupport.newKakaoId;
import static com.tripcanvas.api.TestSupport.read;
import static com.tripcanvas.api.TestSupport.readUuid;
import static com.tripcanvas.api.TestSupport.verifiedClaims;
import static com.tripcanvas.api.TestSupport.xsrf;
import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.nimbusds.jwt.JWTClaimsSet;
import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.auth.ParticipantTokens;
import com.tripcanvas.api.invite.InviteRole;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

@ApiIntegrationTest
class TripApiTest {

    @Autowired
    MockMvcTester mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    ParticipantTokens tokens;

    // --- 만들기 ---

    @Test
    @DisplayName("로그인 없이 여행을 만들면 401")
    void createWithoutLogin() {
        MvcTestResult result = mvc.post().uri("/api/trips").with(xsrf())
                .contentType(MediaType.APPLICATION_JSON).content(tripJson("로그인 없이", "2027-03-14", "2027-03-16"))
                .exchange();

        assertThat(result).hasStatus(HttpStatus.UNAUTHORIZED)
                .hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .bodyJson().extractingPath("$.code").isEqualTo("UNAUTHORIZED");
        assertThat(jdbc.queryForObject("select count(*) from trip where title = '로그인 없이'", Integer.class))
                .isZero();
    }

    @Test
    @DisplayName("여행을 만들면 만든 사람 참여자, 편집용·보기용 초대, 편집 권한 토큰이 함께 생긴다")
    void createTrip() {
        long kakaoId = newKakaoId();
        MvcTestResult result = createTrip(kakaoId, "  부산 2박 3일  ", "2027-03-14", "2027-03-16", " 부산 ");

        assertThat(result).hasStatus(HttpStatus.CREATED);
        UUID tripId = readUuid(result, "$.trip.id");
        assertThat(result.getResponse().getHeader("Location")).isEqualTo("/api/trips/" + tripId);
        Map<String, Object> trip = new HashMap<>(Map.of(
                "id", tripId.toString(),
                "title", "부산 2박 3일",
                "startDate", "2027-03-14",
                "endDate", "2027-03-16",
                "region", "부산",
                "country", "KR"));
        // 시간대를 고르지 않았다(결정 0095).
        trip.put("timeZone", null);
        assertThat(result).bodyJson().extractingPath("$.trip").isEqualTo(trip);

        Map<String, Object> owner = jdbc.queryForMap(
                "select p.id, p.nickname, p.color, p.kakao_account_id from trip t join participant p on p.id = t.created_by"
                        + " where t.id = ?", tripId);
        assertThat(owner).containsEntry("nickname", "진수")
                .containsEntry("color", "#2563EB")
                .containsEntry("kakao_account_id", kakaoId);

        List<Map<String, Object>> invites = jdbc.queryForList(
                "select token, role, expires_at from invite where trip_id = ? order by role", tripId);
        assertThat(invites).extracting(row -> row.get("role")).containsExactly("EDIT", "VIEW");
        assertThat(invites).allSatisfy(row -> {
            assertThat((String) row.get("token")).hasSize(43).matches("[A-Za-z0-9_-]{43}");
            assertThat(row.get("expires_at")).isNull();
        });

        JWTClaimsSet claims = verifiedClaims(read(result, "$.participantToken"));
        assertThat(claims.getSubject()).isEqualTo(owner.get("id").toString());
        assertThat(claims.getClaim("trip")).isEqualTo(tripId.toString());
        assertThat(claims.getClaim("role")).isEqualTo("EDIT");
    }

    @Test
    @DisplayName("참여자 토큰: iss·sub·trip·role·iat·exp가 있고 30일 뒤 만료된다")
    void tokenContents() throws Exception {
        Instant before = Instant.now().truncatedTo(ChronoUnit.SECONDS);
        MvcTestResult result = createTrip(newKakaoId(), "토큰", "2027-03-14", "2027-03-14", "서울");
        Instant after = Instant.now();

        String token = read(result, "$.participantToken");
        JWTClaimsSet claims = verifiedClaims(token);
        assertThat(claims.getClaims().keySet()).containsExactlyInAnyOrder("iss", "sub", "trip", "role", "iat", "exp");
        assertThat(claims.getIssuer()).isEqualTo("tripcanvas");
        assertThat(UUID.fromString(claims.getSubject())).isNotNull();
        assertThat(claims.getClaim("trip")).isEqualTo(read(result, "$.trip.id"));
        assertThat(claims.getClaim("role")).isEqualTo("EDIT");
        Instant issuedAt = claims.getIssueTime().toInstant();
        assertThat(issuedAt).isBetween(before, after);
        assertThat(Duration.between(issuedAt, claims.getExpirationTime().toInstant())).isEqualTo(Duration.ofDays(30));
        // 숫자는 초 단위 NumericDate다.
        String payload = new String(java.util.Base64.getUrlDecoder().decode(token.split("\\.")[1]),
                StandardCharsets.UTF_8);
        assertThat(JsonPath.<Object>read(payload, "$.exp")).isInstanceOf(Number.class);
        assertThat(JsonPath.<Number>read(payload, "$.exp").longValue())
                .isEqualTo(JsonPath.<Number>read(payload, "$.iat").longValue() + 30L * 24 * 60 * 60);
    }

    @Test
    @DisplayName("입력 규칙: 앞뒤 공백을 지운 제목 1~100자, 지역 1~50자, 끝 날짜 >= 시작 날짜")
    void validation() {
        long kakaoId = newKakaoId();
        assertValidationError(createTrip(kakaoId, "   ", "2027-03-14", "2027-03-16", "부산"));
        assertValidationError(createTrip(kakaoId, "가".repeat(101), "2027-03-14", "2027-03-16", "부산"));
        assertValidationError(createTrip(kakaoId, "제목", "2027-03-14", "2027-03-16", ""));
        assertValidationError(createTrip(kakaoId, "제목", "2027-03-14", "2027-03-16", "가".repeat(51)));
        assertValidationError(createTrip(kakaoId, "제목", "2027-03-16", "2027-03-14", "부산"));
        assertValidationError(mvc.post().uri("/api/trips").with(kakaoLogin(kakaoId, "진수")).with(xsrf())
                .contentType(MediaType.APPLICATION_JSON).content("{\"title\": \"제목\", \"region\": \"부산\"}")
                .exchange());
        assertValidationError(mvc.post().uri("/api/trips").with(kakaoLogin(kakaoId, "진수")).with(xsrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content(tripJson("제목", "2027-13-01", "2027-13-02")).exchange());

        assertThat(createTrip(kakaoId, "가".repeat(100), "2027-03-14", "2027-03-14", "가".repeat(50)))
                .hasStatus(HttpStatus.CREATED);
    }

    @Test
    @DisplayName("기간은 30일(Day 30개)까지 되고, 31일이면 400")
    void maxPeriod() {
        long kakaoId = newKakaoId();
        LocalDate start = LocalDate.of(2027, 7, 1);

        assertThat(createTrip(kakaoId, "30일", start.toString(), start.plusDays(29).toString(), "제주"))
                .hasStatus(HttpStatus.CREATED);
        assertValidationError(createTrip(kakaoId, "31일", start.toString(), start.plusDays(30).toString(), "제주"));
    }

    @Test
    @DisplayName("나라: 보내지 않으면 국내(KR)다. ISO 3166-1 alpha-2 대문자 코드만 받는다(결정 0088)")
    void country() {
        long kakaoId = newKakaoId();
        MvcTestResult overseas = createTripIn(kakaoId, "JP");

        assertThat(overseas).hasStatus(HttpStatus.CREATED)
                .bodyJson().extractingPath("$.trip.country").isEqualTo("JP");
        assertThat(jdbc.queryForObject("select country from trip where id = ?", String.class,
                readUuid(overseas, "$.trip.id"))).isEqualTo("JP");
        assertThat(createTrip(kakaoId, "국내", "2027-03-14", "2027-03-16", "부산"))
                .bodyJson().extractingPath("$.trip.country").isEqualTo("KR");
        assertValidationError(createTripIn(kakaoId, "jp"));
        assertValidationError(createTripIn(kakaoId, "JPN"));
        assertValidationError(createTripIn(kakaoId, "ZZ"));
        assertValidationError(createTripIn(kakaoId, ""));
    }

    @Test
    @DisplayName("시간대: 보내지 않거나 빈 글이면 null이다. IANA 시간대 이름만 받는다(결정 0095)")
    void timeZone() {
        long kakaoId = newKakaoId();
        MvcTestResult chosen = createTripInZone(kakaoId, "US", "\"America/New_York\"");

        assertThat(chosen).hasStatus(HttpStatus.CREATED)
                .bodyJson().extractingPath("$.trip.timeZone").isEqualTo("America/New_York");
        assertThat(jdbc.queryForObject("select time_zone from trip where id = ?", String.class,
                readUuid(chosen, "$.trip.id"))).isEqualTo("America/New_York");
        MvcTestResult blank = createTripInZone(kakaoId, "US", "\"\"");
        assertThat(blank).hasStatus(HttpStatus.CREATED);
        assertThat(jdbc.queryForObject("select time_zone from trip where id = ?", String.class,
                readUuid(blank, "$.trip.id"))).isNull();
        assertThat(createTripInZone(kakaoId, "US", "null")).hasStatus(HttpStatus.CREATED);
        assertThat(createTripIn(kakaoId, "JP")).bodyJson().extractingPath("$.trip.timeZone").isNull();
        assertValidationError(createTripInZone(kakaoId, "US", "\"Mars/Olympus\""));
        assertValidationError(createTripInZone(kakaoId, "US", "\"+09:00\""));
        assertValidationError(createTripInZone(kakaoId, "US", "\"america/new_york\""));
        // 내 여행 목록에도 나온다.
        MvcTestResult list = mvc.get().uri("/api/trips").with(kakaoLogin(kakaoId, "진수")).exchange();
        assertThat(JsonPath.<List<String>>read(body(list), "$[*].timeZone")).contains("America/New_York");
    }

    private MvcTestResult createTripInZone(long kakaoId, String country, String timeZoneJson) {
        return mvc.post().uri("/api/trips")
                .with(kakaoLogin(kakaoId, "진수"))
                .with(xsrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"title": "미국", "startDate": "2027-03-14", "endDate": "2027-03-16", "region": "New York",
                         "country": "%s", "timeZone": %s}
                        """.formatted(country, timeZoneJson))
                .exchange();
    }

    private MvcTestResult createTripIn(long kakaoId, String country) {
        return mvc.post().uri("/api/trips")
                .with(kakaoLogin(kakaoId, "진수"))
                .with(xsrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"title": "도쿄", "startDate": "2027-03-14", "endDate": "2027-03-16", "region": "도쿄",
                         "country": "%s"}
                        """.formatted(country))
                .exchange();
    }

    // --- 내 여행 목록 ---

    @Test
    @DisplayName("GET /api/trips: 내가 만든 여행만 최근 것부터, pinCount는 trip_summary에서 읽는다")
    void listMine() {
        long me = newKakaoId();
        UUID first = readUuid(createTrip(me, "첫 여행", "2027-03-14", "2027-03-16", "부산"), "$.trip.id");
        UUID second = readUuid(createTrip(me, "두 번째 여행", "2027-04-01", "2027-04-02", "강릉"), "$.trip.id");
        UUID others = readUuid(createTrip(newKakaoId(), "남의 여행", "2027-04-01", "2027-04-02", "강릉"), "$.trip.id");
        // 실시간 서버가 저장할 때 쓰는 것처럼 넣는다.
        jdbc.update("insert into trip_summary (trip_id, pin_count, updated_at) values (?, ?, now())", first, 15);
        jdbc.update("insert into trip_summary (trip_id, pin_count, updated_at) values (?, ?, now())", others, 3);

        MvcTestResult result = mvc.get().uri("/api/trips").with(kakaoLogin(me, "진수")).exchange();

        assertThat(result).hasStatusOk();
        List<Map<String, Object>> trips = JsonPath.read(body(result), "$");
        assertThat(trips).extracting(trip -> trip.get("id"))
                .containsExactly(second.toString(), first.toString());
        assertThat(trips.get(0)).containsEntry("title", "두 번째 여행")
                .containsEntry("startDate", "2027-04-01")
                .containsEntry("endDate", "2027-04-02")
                .containsEntry("region", "강릉")
                .containsEntry("country", "KR")
                .containsEntry("pinCount", 0);
        assertThat(trips.get(1)).containsEntry("pinCount", 15);
        // 참여자는 들어온 순서대로, 만든 사람에게 owner가 붙는다.
        assertThat(JsonPath.<List<Map<String, Object>>>read(body(result), "$[1].participants"))
                .singleElement()
                .satisfies(owner -> assertThat(owner).containsEntry("nickname", "진수")
                        .containsEntry("color", "#2563EB").containsEntry("owner", true));
        // 나중에 들어온 사람의 id(UUID v7)가 더 크다. 그 순서를 흉내 낸다.
        UUID later = UUID.fromString("ffffffff-ffff-7fff-8fff-%012x".formatted(System.nanoTime() & 0xffffffffffffL));
        jdbc.update("insert into participant (id, trip_id, nickname, color) values (?, ?, '민지', '#DB2777')",
                later, first);
        MvcTestResult again = mvc.get().uri("/api/trips").with(kakaoLogin(me, "진수")).exchange();
        assertThat(JsonPath.<List<String>>read(body(again), "$[1].participants[*].nickname"))
                .containsExactly("진수", "민지");
        assertThat(JsonPath.<List<String>>read(body(again), "$[0].participants[*].nickname"))
                .containsExactly("진수");
    }

    @Test
    @DisplayName("GET /api/trips: 로그인하지 않았으면 401")
    void listWithoutLogin() {
        assertThat(mvc.get().uri("/api/trips").exchange()).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    // --- 만든 사람 토큰 다시 받기, 초대 코드 ---

    @Test
    @DisplayName("POST /api/trips/{id}/token: 내 여행이면 만든 사람의 편집 토큰을 다시 준다")
    void reissueOwnerToken() {
        long me = newKakaoId();
        MvcTestResult created = createTrip(me, "토큰 다시", "2027-03-14", "2027-03-16", "부산");
        UUID tripId = readUuid(created, "$.trip.id");
        String ownerId = verifiedClaims(read(created, "$.participantToken")).getSubject();

        MvcTestResult result = mvc.post().uri("/api/trips/{id}/token", tripId)
                .with(kakaoLogin(me, "진수")).with(xsrf()).exchange();

        assertThat(result).hasStatusOk();
        JWTClaimsSet claims = verifiedClaims(read(result, "$.participantToken"));
        assertThat(claims.getSubject()).isEqualTo(ownerId);
        assertThat(claims.getClaim("trip")).isEqualTo(tripId.toString());
        assertThat(claims.getClaim("role")).isEqualTo("EDIT");
    }

    @Test
    @DisplayName("남의 여행의 토큰·초대 코드를 달라고 하면 403, 없는 여행이면 404")
    void othersTripIsForbidden() {
        UUID tripId = readUuid(createTrip(newKakaoId(), "남의 여행", "2027-03-14", "2027-03-16", "부산"), "$.trip.id");
        long stranger = newKakaoId();

        assertThat(mvc.post().uri("/api/trips/{id}/token", tripId).with(kakaoLogin(stranger, "남")).with(xsrf()))
                .hasStatus(HttpStatus.FORBIDDEN).bodyJson().extractingPath("$.code").isEqualTo("FORBIDDEN");
        assertThat(mvc.get().uri("/api/trips/{id}/invites", tripId).with(kakaoLogin(stranger, "남")))
                .hasStatus(HttpStatus.FORBIDDEN).bodyJson().extractingPath("$.code").isEqualTo("FORBIDDEN");

        UUID missing = UUID.randomUUID();
        assertThat(mvc.post().uri("/api/trips/{id}/token", missing).with(kakaoLogin(stranger, "남")).with(xsrf()))
                .hasStatus(HttpStatus.NOT_FOUND).bodyJson().extractingPath("$.code").isEqualTo("NOT_FOUND");
        assertThat(mvc.get().uri("/api/trips/{id}/invites", missing).with(kakaoLogin(stranger, "남")))
                .hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    @DisplayName("GET /api/trips/{id}/invites: 편집용·보기용 초대 코드를 준다")
    void inviteCodes() {
        long me = newKakaoId();
        UUID tripId = readUuid(createTrip(me, "초대", "2027-03-14", "2027-03-16", "부산"), "$.trip.id");

        MvcTestResult result = mvc.get().uri("/api/trips/{id}/invites", tripId).with(kakaoLogin(me, "진수")).exchange();

        assertThat(result).hasStatusOk();
        String edit = read(result, "$.edit");
        String view = read(result, "$.view");
        assertThat(edit).hasSize(43).isNotEqualTo(view);
        assertThat(view).hasSize(43);
        assertThat(jdbc.queryForObject("select role from invite where token = ?", String.class, edit)).isEqualTo("EDIT");
        assertThat(jdbc.queryForObject("select role from invite where token = ?", String.class, view)).isEqualTo("VIEW");
    }

    // --- 참여자 토큰으로 부르는 것 ---

    @Nested
    @DisplayName("참여자 토큰 요청")
    class ParticipantTokenRequests {

        @Test
        @DisplayName("GET /api/trips/{id}: 토큰의 여행이면 여행 정보를 준다")
        void getTrip() {
            MvcTestResult created = createTrip(newKakaoId(), "제주 여행", "2027-05-01", "2027-05-03", "제주");
            UUID tripId = readUuid(created, "$.trip.id");

            MvcTestResult result = mvc.get().uri("/api/trips/{id}", tripId)
                    .header("Authorization", "Bearer " + read(created, "$.participantToken"))
                    .exchange();

            assertThat(result).hasStatusOk().bodyJson().isStrictlyEqualTo("""
                    {"id": "%s", "title": "제주 여행", "startDate": "2027-05-01", "endDate": "2027-05-03", "region": "제주",
                     "country": "KR", "timeZone": null}
                    """.formatted(tripId));
        }

        @Test
        @DisplayName("GET /api/trips/{id}/participants: 참여자 목록(id, 닉네임, 색, 만든 사람인지)")
        void participants() {
            MvcTestResult created = createTrip(newKakaoId(), "목록", "2027-05-01", "2027-05-03", "제주");
            UUID tripId = readUuid(created, "$.trip.id");
            String token = read(created, "$.participantToken");

            MvcTestResult result = mvc.get().uri("/api/trips/{id}/participants", tripId)
                    .header("Authorization", "Bearer " + token)
                    .exchange();

            assertThat(result).hasStatusOk().bodyJson().isStrictlyEqualTo("""
                    [{"id": "%s", "nickname": "진수", "color": "#2563EB", "owner": true, "removed": false, "role": "EDIT"}]
                    """.formatted(verifiedClaims(token).getSubject()));
        }

        @Test
        @DisplayName("다른 여행의 토큰이면 403")
        void otherTripsToken() {
            UUID tripA = readUuid(createTrip(newKakaoId(), "A", "2027-05-01", "2027-05-03", "제주"), "$.trip.id");
            String tokenB = read(createTrip(newKakaoId(), "B", "2027-05-01", "2027-05-03", "제주"), "$.participantToken");

            assertThat(mvc.get().uri("/api/trips/{id}", tripA).header("Authorization", "Bearer " + tokenB))
                    .hasStatus(HttpStatus.FORBIDDEN).bodyJson().extractingPath("$.code").isEqualTo("FORBIDDEN");
            assertThat(mvc.get().uri("/api/trips/{id}/participants", tripA).header("Authorization", "Bearer " + tokenB))
                    .hasStatus(HttpStatus.FORBIDDEN).bodyJson().extractingPath("$.code").isEqualTo("FORBIDDEN");
        }

        @Test
        @DisplayName("토큰이 없거나, 서명·발급자가 틀리거나, 만료되었으면 401")
        void invalidTokens() {
            MvcTestResult created = createTrip(newKakaoId(), "토큰", "2027-05-01", "2027-05-03", "제주");
            UUID tripId = readUuid(created, "$.trip.id");
            String sub = verifiedClaims(read(created, "$.participantToken")).getSubject();
            Instant now = Instant.now();

            assertUnauthorized(mvc.get().uri("/api/trips/{id}", tripId).exchange());
            assertUnauthorized(get(tripId, "not-a-jwt"));
            assertUnauthorized(get(tripId, sign(ApiIntegrationTest.JWT_SECRET, "tripcanvas", sub, tripId,
                    now.minus(Duration.ofDays(31)), now.minus(Duration.ofDays(1)))));
            assertUnauthorized(get(tripId, sign(ApiIntegrationTest.JWT_SECRET, "someone-else", sub, tripId,
                    now, now.plus(Duration.ofDays(30)))));
            assertUnauthorized(get(tripId, sign("another-secret-that-is-long-enough-0123456789", "tripcanvas", sub,
                    tripId, now, now.plus(Duration.ofDays(30)))));
        }

        @Test
        @DisplayName("세션 쿠키만으로는 부를 수 없다(401)")
        void sessionIsNotEnough() {
            long me = newKakaoId();
            UUID tripId = readUuid(createTrip(me, "세션", "2027-05-01", "2027-05-03", "제주"), "$.trip.id");
            MockHttpSession session = loggedInSession(kakaoUser(me, "진수"));

            assertThat(mvc.get().uri("/api/trips").session(session)).hasStatusOk();
            assertUnauthorized(mvc.get().uri("/api/trips/{id}", tripId).session(session).exchange());
            assertUnauthorized(mvc.get().uri("/api/trips/{id}/participants", tripId).session(session).exchange());
        }

        @Test
        @DisplayName("서명은 맞지만 DB에 없는 참여자나 여행이면 401(결정 0036)")
        void unknownParticipant() {
            MvcTestResult created = createTrip(newKakaoId(), "있는 여행", "2027-05-01", "2027-05-03", "제주");
            UUID tripId = readUuid(created, "$.trip.id");
            String ownerId = verifiedClaims(read(created, "$.participantToken")).getSubject();
            UUID missing = UUID.randomUUID();
            Instant now = Instant.now();

            assertUnauthorized(get(missing, sign(ApiIntegrationTest.JWT_SECRET, "tripcanvas",
                    UUID.randomUUID().toString(), missing, now, now.plus(Duration.ofDays(30)))));
            assertUnauthorized(get(tripId, sign(ApiIntegrationTest.JWT_SECRET, "tripcanvas",
                    UUID.randomUUID().toString(), tripId, now, now.plus(Duration.ofDays(30)))));
            // 참여자는 있지만 토큰의 여행이 그 사람의 여행이 아니다.
            UUID otherTrip = readUuid(createTrip(newKakaoId(), "다른 여행", "2027-05-01", "2027-05-03", "제주"),
                    "$.trip.id");
            assertUnauthorized(get(otherTrip, sign(ApiIntegrationTest.JWT_SECRET, "tripcanvas", ownerId, otherTrip,
                    now, now.plus(Duration.ofDays(30)))));
        }

        @Test
        @DisplayName("PUT /api/trips/{id}: 편집 권한이면 제목, 기간, 지역을 바꾸고 바뀐 여행을 준다")
        void update() {
            MvcTestResult created = createTrip(newKakaoId(), "부산 여행", "2027-05-01", "2027-05-03", "부산");
            UUID tripId = readUuid(created, "$.trip.id");
            String token = read(created, "$.participantToken");

            MvcTestResult result = put(tripId, token, """
                    {"title": "  부산·경주 여행 ", "startDate": "2027-05-02", "endDate": "2027-05-05", "region": "부산"}
                    """);

            assertThat(result).hasStatusOk().bodyJson().isStrictlyEqualTo("""
                    {"id": "%s", "title": "부산·경주 여행", "startDate": "2027-05-02", "endDate": "2027-05-05", "region": "부산",
                     "country": "KR", "timeZone": null}
                    """.formatted(tripId));
            assertThat(get(tripId, token)).bodyJson().extractingPath("$.endDate").isEqualTo("2027-05-05");
        }

        @Test
        @DisplayName("PUT /api/trips/{id}: 만들 때와 같은 입력 규칙이다(끝 >= 시작, 30일까지)")
        void updateValidation() {
            MvcTestResult created = createTrip(newKakaoId(), "규칙", "2027-05-01", "2027-05-03", "부산");
            UUID tripId = readUuid(created, "$.trip.id");
            String token = read(created, "$.participantToken");

            assertValidationError(put(tripId, token, tripJson("규칙", "2027-05-03", "2027-05-01")));
            assertValidationError(put(tripId, token, tripJson("규칙", "2027-05-01", "2027-05-31")));
            assertValidationError(put(tripId, token, tripJson(" ", "2027-05-01", "2027-05-02")));
            assertThat(put(tripId, token, tripJson("규칙", "2027-05-01", "2027-05-30"))).hasStatusOk();
        }

        @Test
        @DisplayName("PUT /api/trips/{id}: 보기 권한이나 다른 여행의 토큰이면 403, 세션만 있으면 401")
        void updateForbidden() {
            long me = newKakaoId();
            MvcTestResult created = createTrip(me, "권한", "2027-05-01", "2027-05-03", "부산");
            UUID tripId = readUuid(created, "$.trip.id");
            UUID ownerId = UUID.fromString(verifiedClaims(read(created, "$.participantToken")).getSubject());
            String viewToken = tokens.issue(ownerId, tripId, InviteRole.VIEW);
            String otherToken = read(createTrip(newKakaoId(), "남", "2027-05-01", "2027-05-03", "제주"),
                    "$.participantToken");
            String body = tripJson("바꿈", "2027-05-01", "2027-05-02");

            assertThat(put(tripId, viewToken, body)).hasStatus(HttpStatus.FORBIDDEN)
                    .bodyJson().extractingPath("$.code").isEqualTo("FORBIDDEN");
            assertThat(put(tripId, otherToken, body)).hasStatus(HttpStatus.FORBIDDEN);
            assertUnauthorized(mvc.put().uri("/api/trips/{id}", tripId)
                    .session(loggedInSession(kakaoUser(me, "진수")))
                    .contentType(MediaType.APPLICATION_JSON).content(body).exchange());
            assertThat(jdbc.queryForObject("select title from trip where id = ?", String.class, tripId))
                    .isEqualTo("권한");
        }

        @Test
        @DisplayName("PUT /api/trips/{id}: 나라를 보내면 바꾸고, 빼면 그대로 둔다(결정 0088)")
        void updateCountry() {
            MvcTestResult created = createTrip(newKakaoId(), "여행", "2027-05-01", "2027-05-03", "부산");
            UUID tripId = readUuid(created, "$.trip.id");
            String token = read(created, "$.participantToken");

            assertThat(put(tripId, token, """
                    {"title": "여행", "startDate": "2027-05-01", "endDate": "2027-05-03", "region": "오사카",
                     "country": "JP"}
                    """)).hasStatusOk().bodyJson().extractingPath("$.country").isEqualTo("JP");
            assertThat(put(tripId, token, tripJson("나라 없이", "2027-05-01", "2027-05-03")))
                    .hasStatusOk().bodyJson().extractingPath("$.country").isEqualTo("JP");
            assertValidationError(put(tripId, token, """
                    {"title": "여행", "startDate": "2027-05-01", "endDate": "2027-05-03", "region": "부산",
                     "country": "XX"}
                    """));
            assertThat(get(tripId, token)).bodyJson().extractingPath("$.country").isEqualTo("JP");
        }

        @Test
        @DisplayName("PUT /api/trips/{id}: 시간대를 빼면 그대로 두고, 나라가 바뀌면 지운다(결정 0095)")
        void updateTimeZone() {
            MvcTestResult created = createTrip(newKakaoId(), "여행", "2027-05-01", "2027-05-03", "부산");
            UUID tripId = readUuid(created, "$.trip.id");
            String token = read(created, "$.participantToken");
            String us = """
                    {"title": "여행", "startDate": "2027-05-01", "endDate": "2027-05-03", "region": "Hawaii",
                     "country": "US"%s}
                    """;

            assertThat(put(tripId, token, us.formatted(", \"timeZone\": \"Pacific/Honolulu\"")))
                    .hasStatusOk().bodyJson().extractingPath("$.timeZone").isEqualTo("Pacific/Honolulu");
            // 나라가 같으면 빼거나 빈 글로 보내도 그대로다.
            assertThat(put(tripId, token, us.formatted(""))).hasStatusOk()
                    .bodyJson().extractingPath("$.timeZone").isEqualTo("Pacific/Honolulu");
            assertThat(put(tripId, token, us.formatted(", \"timeZone\": \"\""))).hasStatusOk()
                    .bodyJson().extractingPath("$.timeZone").isEqualTo("Pacific/Honolulu");
            assertThat(put(tripId, token, tripJson("나라 없이", "2027-05-01", "2027-05-03")))
                    .hasStatusOk().bodyJson().extractingPath("$.timeZone").isEqualTo("Pacific/Honolulu");
            assertValidationError(put(tripId, token, us.formatted(", \"timeZone\": \"Hawaii\"")));
            // 나라를 바꾸고 시간대를 보내지 않으면 지운다. 하와이 시간은 일본 여행의 것이 아니다.
            assertThat(put(tripId, token, """
                    {"title": "여행", "startDate": "2027-05-01", "endDate": "2027-05-03", "region": "Osaka",
                     "country": "JP"}
                    """)).hasStatusOk().bodyJson().extractingPath("$.timeZone").isNull();
            assertThat(jdbc.queryForObject("select time_zone from trip where id = ?", String.class, tripId))
                    .isNull();
            // 나라를 바꾸며 시간대를 함께 보내면 그 값이다.
            assertThat(put(tripId, token, """
                    {"title": "여행", "startDate": "2027-05-01", "endDate": "2027-05-03", "region": "Perth",
                     "country": "AU", "timeZone": "Australia/Perth"}
                    """)).hasStatusOk().bodyJson().extractingPath("$.timeZone").isEqualTo("Australia/Perth");
            assertThat(get(tripId, token)).bodyJson().extractingPath("$.timeZone").isEqualTo("Australia/Perth");
        }

        private MvcTestResult put(UUID tripId, String token, String json) {
            return mvc.put().uri("/api/trips/{id}", tripId).header("Authorization", "Bearer " + token)
                    .contentType(MediaType.APPLICATION_JSON).content(json).exchange();
        }

        private MvcTestResult get(UUID tripId, String token) {
            return mvc.get().uri("/api/trips/{id}", tripId).header("Authorization", "Bearer " + token).exchange();
        }
    }

    // --- 도우미 ---

    private MvcTestResult createTrip(long kakaoId, String title, String startDate, String endDate, String region) {
        return mvc.post().uri("/api/trips")
                .with(kakaoLogin(kakaoId, "진수"))
                .with(xsrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"title": "%s", "startDate": "%s", "endDate": "%s", "region": "%s"}
                        """.formatted(title, startDate, endDate, region))
                .exchange();
    }

    private static String tripJson(String title, String startDate, String endDate) {
        return """
                {"title": "%s", "startDate": "%s", "endDate": "%s", "region": "부산"}
                """.formatted(title, startDate, endDate);
    }

    private static void assertValidationError(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.BAD_REQUEST)
                .hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .bodyJson().extractingPath("$.code").isEqualTo("VALIDATION");
    }

    private static void assertUnauthorized(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.UNAUTHORIZED)
                .hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .bodyJson().extractingPath("$.code").isEqualTo("UNAUTHORIZED");
    }

    private static String sign(String secret, String issuer, String sub, UUID tripId, Instant issuedAt,
            Instant expiresAt) {
        var key = new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
        var encoder = NimbusJwtEncoder.withSecretKey(key).algorithm(MacAlgorithm.HS256).build();
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(issuer)
                .subject(sub)
                .claim("trip", tripId.toString())
                .claim("role", "EDIT")
                .issuedAt(issuedAt)
                .expiresAt(expiresAt)
                .build();
        return encoder.encode(JwtEncoderParameters.from(JwsHeader.with(MacAlgorithm.HS256).build(), claims))
                .getTokenValue();
    }

    /** 실제로 로그인한 것처럼 세션에 보안 컨텍스트를 넣는다. */
    private static MockHttpSession loggedInSession(OAuth2User user) {
        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(new OAuth2AuthenticationToken(user, user.getAuthorities(), "kakao"));
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY, context);
        return session;
    }
}
