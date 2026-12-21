package com.tripcanvas.api.account;

import static com.tripcanvas.api.TestSupport.kakaoLogin;
import static com.tripcanvas.api.TestSupport.newKakaoId;
import static com.tripcanvas.api.TestSupport.read;
import static com.tripcanvas.api.TestSupport.readUuid;
import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.FakeKakaoLocalServer;
import com.tripcanvas.api.TestSupport;
import com.tripcanvas.api.auth.KakaoAccount;
import com.tripcanvas.api.participant.RealtimeAccessNotifier;
import com.tripcanvas.api.trip.TripService;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.Connection;
import java.sql.Statement;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import javax.sql.DataSource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.postgresql.PGConnection;
import org.postgresql.PGNotification;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.web.util.UriComponentsBuilder;

/** 탈퇴 {@code DELETE /api/me}(결정 0089). */
@ApiIntegrationTest
class AccountApiTest {

    private static final String UNLINK = KakaoUnlink.UNLINK_PATH;

    @Autowired
    MockMvcTester mvc;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    DataSource dataSource;

    @Autowired
    FakeKakaoLocalServer kakao;

    @Autowired
    KakaoUnlink unlink;

    @Autowired
    TripService tripService;

    @LocalServerPort
    int port;

    long owner;

    @BeforeEach
    void setUp() {
        kakao.reset();
        owner = newKakaoId();
        kakao.reply(UNLINK, 200, "{\"id\": " + owner + "}");
    }

    @AfterEach
    void tearDown() {
        kakao.reset();
    }

    @Test
    @DisplayName("내가 만든 여행을 모두 지우고 실시간 서버에 알린다. 함께 쓰던 사람의 토큰, 초대, 기록 링크가 막힌다. 남의 여행에 들어간 내 참여자 행은 남는다")
    void deletesOwnedTrips() throws Exception {
        Created shared = createTrip(owner, "부산 2박 3일");
        Created alone = createTrip(owner, "혼자 가는 여행");
        String editCode = editCode(owner, shared.tripId());
        String minjiToken = read(join(editCode, "민지", "#DB2777"), "$.participantToken");
        storeDocument("trip:" + shared.tripId());
        storeDocument("page:%s:%s".formatted(shared.tripId(), UUID.randomUUID()));
        String recapToken = "A".repeat(43);
        jdbc.sql("insert into trip_recap (trip_id, token, summary) values (?, ?, '{}'::jsonb)")
                .params(shared.tripId(), recapToken).update();

        // 남이 만든 여행에 초대 링크로 들어간다. 이 행에는 내 카카오 회원번호가 없다.
        long stranger = newKakaoId();
        Created othersTrip = createTrip(stranger, "남의 여행");
        String guestToken = read(join(editCode(stranger, othersTrip.tripId()), "진수", "#047857"),
                "$.participantToken");

        List<String> payloads = listening(() -> assertThat(withdraw(owner)).hasStatus(HttpStatus.NO_CONTENT));

        assertThat(payloads).containsExactlyInAnyOrder(shared.tripId().toString(), alone.tripId().toString());
        for (UUID tripId : List.of(shared.tripId(), alone.tripId())) {
            assertThat(count("select count(*) from trip where id = ?", tripId)).isZero();
            assertThat(count("select count(*) from participant where trip_id = ?", tripId)).isZero();
            assertThat(count("select count(*) from invite where trip_id = ?", tripId)).isZero();
            assertThat(count("select count(*) from yjs_document where trip_id = ?", tripId)).isZero();
            assertThat(count("select count(*) from trip_photo_cleanup where trip_id = ?", tripId)).isOne();
        }
        assertThat(count("select count(*) from trip_recap where token = ?", recapToken)).isZero();
        assertThat(mvc.get().uri("/api/recaps/{token}", recapToken)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.get().uri("/api/invites/{code}", editCode)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(getTrip(shared.tripId(), shared.ownerToken())).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(getTrip(shared.tripId(), minjiToken)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(getTrip(alone.tripId(), alone.ownerToken())).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(count("select count(*) from participant where kakao_account_id = ?", owner)).isZero();

        assertThat(getTrip(othersTrip.tripId(), guestToken)).hasStatusOk();
        assertThat(getTrip(othersTrip.tripId(), othersTrip.ownerToken())).hasStatusOk();
        assertThat(count("select count(*) from participant where trip_id = ?", othersTrip.tripId())).isEqualTo(2);
    }

    @Test
    @DisplayName("카카오 연결을 끊는다. 어드민 키와 회원번호를 form으로 보내고, 끊으면 할 일 줄을 지운다")
    void unlinksKakao() {
        createTrip(owner, "부산");

        assertThat(withdraw(owner)).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(kakao.requests()).singleElement().satisfies(request -> {
            assertThat(request.method()).isEqualTo("POST");
            assertThat(request.path()).isEqualTo(UNLINK);
            assertThat(request.authorization()).isEqualTo("KakaoAK " + ApiIntegrationTest.KAKAO_ADMIN_KEY);
            assertThat(request.form()).isEqualTo(Map.of("target_id_type", "user_id", "target_id", Long.toString(owner)));
        });
        assertThat(unlinkRows(owner)).isZero();
    }

    @Test
    @DisplayName("만든 여행이 없어도 탈퇴하고 연결을 끊는다")
    void withdrawsWithoutTrips() {
        assertThat(withdraw(owner)).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(kakao.requests()).hasSize(1);
        assertThat(unlinkRows(owner)).isZero();
    }

    @Test
    @DisplayName("카카오가 실패해도 탈퇴는 된다. 할 일 줄이 남아 뒤로 미뤄지고, 다시 하면 끊고 지운다")
    void retriesFailedUnlink() {
        Created trip = createTrip(owner, "부산");
        kakao.reply(UNLINK, 500, "{\"msg\": \"internal error\", \"code\": -1}");

        assertThat(withdraw(owner)).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(count("select count(*) from trip where id = ?", trip.tripId())).isZero();
        assertThat(unlinkRows(owner)).isOne();
        assertThat(jdbc.sql("""
                        select attempts = 1 and run_after > now() + interval '1 hour'
                          from kakao_unlink where kakao_account_id = ?
                        """)
                .param(owner).query(Boolean.class).single()).isTrue();

        // 때가 되지 않은 줄은 다시 하지 않는다.
        unlink.run();
        assertThat(kakao.requests()).hasSize(1);

        kakao.reply(UNLINK, 200, "{\"id\": " + owner + "}");
        jdbc.sql("update kakao_unlink set run_after = now() - interval '1 second' where kakao_account_id = ?")
                .param(owner).update();
        unlink.run();

        assertThat(kakao.requests()).filteredOn(request -> owner == Long.parseLong(request.form().get("target_id")))
                .hasSize(2);
        assertThat(unlinkRows(owner)).isZero();
    }

    @Test
    @DisplayName("카카오가 이 앱에 연결되지 않은 사용자(-101)라고 하면 이미 끊은 것으로 보고 줄을 지운다")
    void alreadyUnlinked() {
        kakao.reply(UNLINK, 400, "{\"msg\": \"NotRegisteredUserException\", \"code\": -101}");

        assertThat(withdraw(owner)).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(kakao.requests()).hasSize(1);
        assertThat(unlinkRows(owner)).isZero();
    }

    @Test
    @DisplayName("어드민 키가 없으면 끊기만 건너뛴다. 줄을 적지 않고 카카오도 부르지 않는다. 여행은 지운다")
    void skipsUnlinkWithoutAdminKey() {
        KakaoUnlink withoutKey = new KakaoUnlink(
                new KakaoUnlinkProperties(kakao.baseUrl(), "", Duration.ofSeconds(3), Duration.ofDays(1)), jdbc);
        Created trip = createTrip(owner, "부산");

        boolean scheduled = new AccountService(tripService, new TermsConsents(jdbc), withoutKey)
                .withdraw(new KakaoAccount(owner, "진수"));
        withoutKey.tryNow(owner);
        withoutKey.run();

        assertThat(scheduled).isFalse();
        assertThat(count("select count(*) from trip where id = ?", trip.tripId())).isZero();
        assertThat(unlinkRows(owner)).isZero();
        assertThat(kakao.requests()).isEmpty();
    }

    @Test
    @DisplayName("로그인하지 않으면 401, CSRF 헤더가 없으면 403, 참여자 토큰으로는 401이다. 아무것도 지우지 않는다")
    void requiresSessionAndCsrf() {
        Created trip = createTrip(owner, "부산");

        assertThat(mvc.delete().uri("/api/me").with(TestSupport.xsrf())).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.delete().uri("/api/me").with(kakaoLogin(owner, "진수"))).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(mvc.delete().uri("/api/me").header("Authorization", "Bearer " + trip.ownerToken())
                .with(TestSupport.xsrf())).hasStatus(HttpStatus.UNAUTHORIZED);

        assertThat(count("select count(*) from trip where id = ?", trip.tripId())).isOne();
        assertThat(getTrip(trip.tripId(), trip.ownerToken())).hasStatusOk();
        assertThat(unlinkRows(owner)).isZero();
        assertThat(kakao.requests()).isEmpty();
    }

    @Test
    @DisplayName("실제 로그인 세션으로 탈퇴하면 세션이 끝나고 JSESSIONID를 지운다. 같은 쿠키로 GET /api/me가 401이다")
    void endsSession() throws Exception {
        HttpClient client = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
        String session = login(client, owner);
        String xsrf = UUID.randomUUID().toString();

        HttpResponse<Void> withdrawn = client.send(HttpRequest.newBuilder(uri("/api/me"))
                .header("Cookie", session + "; XSRF-TOKEN=" + xsrf)
                .header("X-XSRF-TOKEN", xsrf)
                .DELETE().build(), HttpResponse.BodyHandlers.discarding());

        assertThat(withdrawn.statusCode()).isEqualTo(204);
        assertThat(withdrawn.headers().allValues("Set-Cookie"))
                .anySatisfy(cookie -> assertThat(cookie).startsWith("JSESSIONID=;").contains("Expires=Thu, 01 Jan 1970"));
        HttpResponse<Void> me = client.send(HttpRequest.newBuilder(uri("/api/me")).header("Cookie", session).GET()
                .build(), HttpResponse.BodyHandlers.discarding());
        assertThat(me.statusCode()).isEqualTo(401);
    }

    // --- 도우미 ---

    private record Created(UUID tripId, String ownerToken) {
    }

    private Created createTrip(long kakaoId, String title) {
        MvcTestResult created = mvc.post().uri("/api/trips")
                .with(kakaoLogin(kakaoId, "진수")).with(TestSupport.xsrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"title": "%s", "startDate": "2027-03-14", "endDate": "2027-03-16", "region": "부산"}
                        """.formatted(title))
                .exchange();
        assertThat(created).hasStatus(HttpStatus.CREATED);
        return new Created(readUuid(created, "$.trip.id"), read(created, "$.participantToken"));
    }

    private String editCode(long kakaoId, UUID tripId) {
        return read(mvc.get().uri("/api/trips/{id}/invites", tripId).with(kakaoLogin(kakaoId, "진수")).exchange(),
                "$.edit");
    }

    private MvcTestResult join(String code, String nickname, String color) {
        MvcTestResult joined = mvc.post().uri("/api/invites/{code}/join", code)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"nickname\": \"%s\", \"color\": \"%s\"}".formatted(nickname, color))
                .exchange();
        assertThat(joined).hasStatusOk();
        return joined;
    }

    private MvcTestResult withdraw(long kakaoId) {
        return mvc.delete().uri("/api/me").with(kakaoLogin(kakaoId, "진수")).with(TestSupport.xsrf()).exchange();
    }

    private MvcTestResult getTrip(UUID tripId, String token) {
        return mvc.get().uri("/api/trips/{id}", tripId).header("Authorization", "Bearer " + token).exchange();
    }

    private void storeDocument(String name) {
        jdbc.sql("insert into yjs_document (name, state) values (?, ?)").params(name, new byte[] {0, 0}).update();
    }

    private long count(String sql, Object... args) {
        return jdbc.sql(sql).params(args).query(Long.class).single();
    }

    private long unlinkRows(long kakaoId) {
        return count("select count(*) from kakao_unlink where kakao_account_id = ?", kakaoId);
    }

    /** 일을 하는 동안 {@code tripcanvas_access}로 온 알림 중 이 사람의 여행 것만 모은다. */
    private List<String> listening(ThrowingRunnable action) throws Exception {
        Set<String> mine = Set.copyOf(jdbc.sql("""
                        select t.id::text from trip t join participant p on p.id = t.created_by
                         where p.kakao_account_id = ?
                        """).param(owner).query(String.class).list());
        try (Connection listener = dataSource.getConnection()) {
            try (Statement statement = listener.createStatement()) {
                statement.execute("listen " + RealtimeAccessNotifier.CHANNEL);
            }
            try {
                action.run();
                List<String> found = new ArrayList<>();
                PGNotification[] notifications = listener.unwrap(PGConnection.class).getNotifications(2_000);
                if (notifications != null) {
                    for (PGNotification notification : notifications) {
                        if (mine.contains(notification.getParameter())) {
                            found.add(notification.getParameter());
                        }
                    }
                }
                return found;
            } finally {
                try (Statement statement = listener.createStatement()) {
                    statement.execute("unlisten *");
                }
            }
        }
    }

    @FunctionalInterface
    private interface ThrowingRunnable {
        void run() throws Exception;
    }

    /** 로그인 시작부터 카카오가 돌려보내는 주소까지 실제로 돈다(auth/BrowserSessionTest와 같다). */
    private String login(HttpClient client, long kakaoId) throws Exception {
        HttpResponse<Void> start = client.send(HttpRequest.newBuilder(uri("/oauth2/authorization/kakao")).GET().build(),
                HttpResponse.BodyHandlers.discarding());
        String state = UriComponentsBuilder.fromUriString(start.headers().firstValue("Location").orElseThrow())
                .build().getQueryParams().getFirst("state");
        HttpResponse<Void> callback = client.send(
                HttpRequest.newBuilder(uri("/login/oauth2/code/kakao?code=" + kakaoId + "&state=" + state))
                        .header("Cookie", sessionCookie(start))
                        .GET().build(),
                HttpResponse.BodyHandlers.discarding());
        assertThat(callback.statusCode()).isEqualTo(302);
        return sessionCookie(callback);
    }

    private URI uri(String path) {
        return URI.create("http://localhost:" + port + path);
    }

    private static String sessionCookie(HttpResponse<?> response) {
        return response.headers().allValues("Set-Cookie").stream()
                .filter(cookie -> cookie.startsWith("JSESSIONID="))
                .map(cookie -> cookie.split(";", 2)[0])
                .findFirst()
                .orElseThrow();
    }
}
