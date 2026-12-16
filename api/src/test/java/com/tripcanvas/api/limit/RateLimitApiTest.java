package com.tripcanvas.api.limit;

import static com.tripcanvas.api.TestSupport.kakaoLogin;
import static com.tripcanvas.api.TestSupport.newKakaoId;
import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.FakeKakaoLocalServer;
import com.tripcanvas.api.TestTrips;
import com.tripcanvas.api.TestTrips.Member;
import com.tripcanvas.api.invite.InviteRole;
import io.micrometer.core.instrument.MeterRegistry;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.function.IntFunction;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/** 호출 제한이 실제 요청에 걸리는 것을 본다(결정 0045). 세는 법은 {@link RateLimiterTest}가 본다. */
@ApiIntegrationTest
class RateLimitApiTest {

    private static final String COORD = "/v2/local/geo/coord2address.json";
    private static final String KEYWORD = "/v2/local/search/keyword.json";
    private static final String STATION = "/v2/local/search/category.json";
    private static final String EMPTY = "{\"meta\": {\"is_end\": true, \"total_count\": 0}, \"documents\": []}";

    @Autowired
    MockMvcTester mvc;

    @Autowired
    FakeKakaoLocalServer kakao;

    @Autowired
    TestTrips trips;

    @Autowired
    MeterRegistry registry;

    @BeforeEach
    void replyEmpty() {
        kakao.reset();
        kakao.reply(KEYWORD, 200, EMPTY);
        kakao.reply(COORD, 200, EMPTY);
        kakao.reply(STATION, 200, EMPTY);
    }

    @AfterEach
    void resetKakao() {
        kakao.reset();
    }

    @Test
    @DisplayName("장소: 넘으면 429와 Retry-After를 주고 카카오를 부르지 않는다. 그 시간이 지나면 다시 받는다")
    void placesPerPerson() throws InterruptedException {
        String token = trips.token(InviteRole.VIEW);
        double before = rejected("places", "person");

        MvcTestResult blocked = callUntilBlocked(i -> search(token), ApiIntegrationTest.PLACES_PER_PERSON);

        int sent = kakao.requests().size();
        assertThat(blocked)
                .hasStatus(HttpStatus.TOO_MANY_REQUESTS)
                .hasHeader("Retry-After", "1")
                .hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .bodyJson().extractingPath("$.code").isEqualTo("TOO_MANY_REQUESTS");
        assertThat(sent).isGreaterThanOrEqualTo(ApiIntegrationTest.PLACES_PER_PERSON);
        assertThat(rejected("places", "person")).isEqualTo(before + 1);

        Thread.sleep(1_000);

        assertThat(search(token)).hasStatusOk();
        assertThat(kakao.requests()).hasSize(sent + 1);
    }

    @Test
    @DisplayName("장소: 검색, 주소 찾기, 가까운 역을 함께 센다. 같은 여행의 다른 사람은 따로 센다")
    void placesShareOneCountPerPerson() {
        Member minji = trips.newMember(InviteRole.EDIT);
        Member junho = trips.join(minji.tripId(), InviteRole.EDIT);

        callUntilBlocked(i -> search(minji.token()), ApiIntegrationTest.PLACES_PER_PERSON);

        assertThat(place("/api/places/address", minji.token())).hasStatus(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(place("/api/places/nearest-station", minji.token())).hasStatus(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(search(junho.token())).hasStatusOk();
    }

    @Test
    @DisplayName("장소: 카카오 로그인 세션으로 HEAD를 보내도 센다. 토큰 체인을 거치지 않는 길이다")
    void placesWithSession() {
        long kakaoId = newKakaoId();

        MvcTestResult blocked = callUntilBlocked(
                i -> mvc.head().uri("/api/places/search").param("query", "해운대")
                        .with(kakaoLogin(kakaoId, "진수")).exchange(),
                ApiIntegrationTest.PLACES_PER_PERSON);

        assertThat(blocked).hasStatus(HttpStatus.TOO_MANY_REQUESTS);
    }

    @Test
    @DisplayName("장소: 한 사람이 동시에 불러도 정한 만큼만 카카오로 간다")
    void concurrentCalls() throws Exception {
        String token = trips.token(InviteRole.EDIT);
        int calls = ApiIntegrationTest.PLACES_PER_PERSON * 3;
        List<Future<Integer>> results = new ArrayList<>();
        long started = System.nanoTime();
        int ok = 0;
        try (ExecutorService pool = Executors.newFixedThreadPool(16)) {
            for (int i = 0; i < calls; i++) {
                results.add(pool.submit(() -> search(token).getResponse().getStatus()));
            }
            for (Future<Integer> result : results) {
                int status = result.get();
                assertThat(status).isIn(200, 429);
                ok += status == 200 ? 1 : 0;
            }
        }
        // 1초에 한 번씩 풀린다. 부르는 동안 풀린 것까지만 더 받는다.
        long refilled = (System.nanoTime() - started) / 1_000_000_000L + 1;

        assertThat(ok).isBetween(ApiIntegrationTest.PLACES_PER_PERSON,
                (int) (ApiIntegrationTest.PLACES_PER_PERSON + refilled));
        assertThat(kakao.requests()).hasSize(ok);
    }

    @Test
    @DisplayName("이동 시간: 사람마다 세고 장소 API와 따로 센다")
    void routesPerPerson() {
        String token = trips.token(InviteRole.VIEW);
        // 같은 자리는 카카오를 부르지 않는다. 하루 상한에 걸리지 않고 호출 제한만 본다.
        IntFunction<MvcTestResult> travelTime = i -> mvc.get().uri("/api/places/travel-time").param("mode", "walk")
                .param("fromLat", "35.1").param("fromLng", "129.1").param("toLat", "35.1").param("toLng", "129.1")
                .header("Authorization", "Bearer " + token).exchange();

        MvcTestResult blocked = callUntilBlocked(travelTime, 120);

        assertThat(blocked).hasStatus(HttpStatus.TOO_MANY_REQUESTS)
                .bodyJson().extractingPath("$.code").isEqualTo("TOO_MANY_REQUESTS");
        assertThat(search(token)).hasStatusOk();
    }

    @Test
    @DisplayName("후보 미리보기: 사람마다 세고 본문을 읽기 전에 막는다")
    void previewPerPerson() {
        Member member = trips.newMember(InviteRole.EDIT);

        MvcTestResult blocked = callUntilBlocked(i -> preview(member, "{\"text\": \"광안리\"}"), 40);

        assertThat(blocked).hasStatus(HttpStatus.TOO_MANY_REQUESTS).hasHeader("Retry-After", "15");
        assertThat(preview(member, "이것은 JSON이 아니다")).hasStatus(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(preview(trips.join(member.tripId(), InviteRole.EDIT), "{\"text\": \"광안리\"}")).hasStatusOk();
    }

    @Test
    @DisplayName("사진 올리기: 사람마다 센다. 보기는 세지 않는다")
    void photoUploadPerPerson() {
        Member member = trips.newMember(InviteRole.EDIT);
        IntFunction<MvcTestResult> upload = i -> mvc.post().uri("/api/trips/{id}/photos", member.tripId())
                .header("Authorization", "Bearer " + member.token()).content(new byte[0]).exchange();

        MvcTestResult blocked = callUntilBlocked(upload, 120);

        assertThat(blocked).hasStatus(HttpStatus.TOO_MANY_REQUESTS).hasHeader("Retry-After", "2");
        assertThat(mvc.get().uri("/api/trips/{id}/photos/{photoId}", member.tripId(), member.participantId())
                .header("Authorization", "Bearer " + member.token())).hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    @DisplayName("초대: 확인과 입장을 주소마다 함께 센다. 머리글로 주소를 꾸며도 접속한 주소로 센다")
    void invitePerAddress() {
        double before = rejected("invite", "address");

        MvcTestResult blocked = callUntilBlocked(
                i -> mvc.get().uri("/api/invites/no-such-code").with(from("198.51.100.1"))
                        .header("X-Forwarded-For", "203.0.113." + i)
                        .header("X-Real-IP", "203.0.113." + i)
                        .header("Forwarded", "for=203.0.113." + i).exchange(),
                ApiIntegrationTest.INVITES_PER_ADDRESS);

        assertThat(blocked).hasStatus(HttpStatus.TOO_MANY_REQUESTS).hasHeader("Retry-After", "1");
        assertThat(rejected("invite", "address")).isEqualTo(before + 1);
        assertThat(mvc.get().uri("/api/invites/no-such-code").with(from("198.51.100.2")))
                .hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    @DisplayName("막은 횟수를 Prometheus가 긁어 간다. 막기 전에도 0으로 있다")
    void exposesRejectedCount() {
        assertThat(mvc.get().uri("/actuator/prometheus"))
                .hasStatusOk()
                .bodyText()
                .contains("tripcanvas_rate_limit_rejected_total{limit=\"places\",scope=\"person\"}",
                        "tripcanvas_rate_limit_rejected_total{limit=\"places\",scope=\"address\"}",
                        "tripcanvas_rate_limit_rejected_total{limit=\"routes\",scope=\"person\"}",
                        "tripcanvas_rate_limit_rejected_total{limit=\"routes\",scope=\"address\"}",
                        "tripcanvas_rate_limit_rejected_total{limit=\"preview\",scope=\"person\"}",
                        "tripcanvas_rate_limit_rejected_total{limit=\"photo-upload\",scope=\"person\"}",
                        "tripcanvas_rate_limit_rejected_total{limit=\"invite\",scope=\"address\"}");
    }

    /** 429가 나올 때까지 부른다. {@code capacity}번은 막히지 않아야 하고, 그 뒤 곧 막혀야 한다. */
    private static MvcTestResult callUntilBlocked(IntFunction<MvcTestResult> call, int capacity) {
        for (int i = 0; i < capacity; i++) {
            assertThat(call.apply(i).getResponse().getStatus()).as("%d번째 호출", i + 1).isNotEqualTo(429);
        }
        // 부르는 동안 조금 풀린다.
        for (int i = 0; i < capacity; i++) {
            MvcTestResult result = call.apply(i);
            if (result.getResponse().getStatus() == 429) {
                return result;
            }
        }
        throw new AssertionError(capacity * 2 + "번을 불러도 막히지 않았다.");
    }

    private MvcTestResult search(String token) {
        return mvc.get().uri("/api/places/search").param("query", "해운대")
                .header("Authorization", "Bearer " + token).exchange();
    }

    private MvcTestResult place(String path, String token) {
        return mvc.get().uri(path).param("lat", "35.1").param("lng", "129.1")
                .header("Authorization", "Bearer " + token).exchange();
    }

    private MvcTestResult preview(Member member, String body) {
        return mvc.post().uri("/api/trips/{id}/candidates/preview", member.tripId())
                .header("Authorization", "Bearer " + member.token())
                .contentType(MediaType.APPLICATION_JSON).content(body).exchange();
    }

    private static RequestPostProcessor from(String address) {
        return request -> {
            request.setRemoteAddr(address);
            return request;
        };
    }

    private double rejected(String limit, String scope) {
        return registry.get(RateLimitInterceptor.REJECTED_METRIC).tag("limit", limit).tag("scope", scope)
                .counter().count();
    }
}
