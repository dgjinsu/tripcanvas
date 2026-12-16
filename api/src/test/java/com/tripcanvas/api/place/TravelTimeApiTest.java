package com.tripcanvas.api.place;

import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.FakeKakaoLocalServer;
import com.tripcanvas.api.TestSupport;
import com.tripcanvas.api.TestTrips;
import com.tripcanvas.api.invite.InviteRole;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MockMvcTester.MockMvcRequestBuilder;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/**
 * {@code GET /api/places/travel-time}(결정 0050). 카카오 길찾기는 {@code FakeKakaoLocalServer}가 흉내 낸다.
 * 하루 상한을 세는 법은 {@link RouteCallLimitTest}가 본다.
 */
@ApiIntegrationTest
@ExtendWith(OutputCaptureExtension.class)
class TravelTimeApiTest {

    private static final String WALK = "/v2/routing/walk";
    private static final String TRANSIT = "/v2/routing/publictraffic";
    private static final int DAILY_LIMIT = 900;

    @Autowired
    MockMvcTester mvc;

    @Autowired
    FakeKakaoLocalServer kakao;

    @Autowired
    TestTrips trips;

    @Autowired
    JdbcClient jdbc;

    @BeforeEach
    @AfterEach
    void reset() {
        kakao.reset();
        setCalls(0);
    }

    @Test
    @DisplayName("걷기: x에 경도, y에 위도를 보내고 걸리는 시간과 거리를 준다. 갈아타는 횟수는 null이다")
    void walk() {
        kakao.reply(WALK, 200, """
                {"route": {"type": "FeatureCollection",
                   "properties": {"totalDistance": 1822, "totalTime": 1838, "landingUrl": "https://map.kakao.com/x"},
                   "features": [{"geometry": {"type": "LineString", "coordinates": [[126.97, 37.55]]}}]},
                 "status": "OK"}
                """);

        MvcTestResult result = travelTime(trips.token(InviteRole.VIEW), "walk").exchange();

        assertThat(result).hasStatusOk();
        assertThat(result).bodyJson().isStrictlyEqualTo("""
                {"status": "OK", "seconds": 1838, "meters": 1822, "transfers": null}
                """);
        assertThat(kakao.requests()).singleElement().satisfies(request -> {
            assertThat(request.path()).isEqualTo(WALK);
            assertThat(request.authorization()).isEqualTo("KakaoAK " + ApiIntegrationTest.KAKAO_CLIENT_ID);
            assertThat(request.query()).isEqualTo(Map.of(
                    "start_x", "126.9706", "start_y", "37.5547", "end_x", "126.9784", "end_y", "37.5666"));
        });
        assertThat(calls(TravelMode.WALK)).isEqualTo(1);
        assertThat(calls(TravelMode.TRANSIT)).isZero();
    }

    @Test
    @DisplayName("대중교통: 가장 빠른 경로 하나를 준다. 시간이 같으면 덜 갈아타는 것이다. 요금은 보내지 않는다")
    void transitPicksFastest() {
        kakao.reply(TRANSIT, 200, """
                {"status": "OK", "properties": {"total": 4}, "routes": [
                  {"properties": {"type": "SUBWAY", "totalDistance": 15591, "totalTime": 2260, "transfers": 1, "fare": {"value": 1650}}},
                  {"properties": {"type": "SUBWAY", "totalDistance": 12044, "totalTime": 1919, "transfers": 2, "fare": {"value": 2350}}},
                  {"properties": {"type": "BUS", "totalDistance": 12100, "totalTime": 1919, "transfers": 0, "fare": {"value": 1500}}},
                  {"properties": {"type": "BUS", "totalDistance": 11711, "totalTime": 3025, "transfers": 0, "fare": {"value": 1500}}}]}
                """);

        MvcTestResult result = travelTime(trips.token(InviteRole.EDIT), "transit").exchange();

        assertThat(result).hasStatusOk();
        assertThat(result).bodyJson().isStrictlyEqualTo("""
                {"status": "OK", "seconds": 1919, "meters": 12100, "transfers": 0}
                """);
        assertThat(kakao.requests()).singleElement()
                .satisfies(request -> assertThat(request.path()).isEqualTo(TRANSIT));
        assertThat(calls(TravelMode.TRANSIT)).isEqualTo(1);
        assertThat(calls(TravelMode.WALK)).isZero();
    }

    @ParameterizedTest(name = "{0} {1} → {2}")
    @CsvSource({
            "walk, SAME_POINT, SAME_PLACE",
            "walk, START_LINK_NOT_FOUND, NO_ROUTE",
            "walk, END_LINK_NOT_FOUND, NO_ROUTE",
            "walk, TOO_MANY_SEARCH_LINK, NO_ROUTE",
            "walk, TOO_FAR_AWAY, NO_ROUTE",
            "walk, ROUTE_RESULT_NOT_FOUND, NO_ROUTE",
            "transit, EQUAL_POINTS, SAME_PLACE",
            "transit, STARTNODES_NULL, NO_ROUTE",
            "transit, ENDNODES_NULL, NO_ROUTE",
            "transit, INVALID_REQUEST, NO_ROUTE",
            "transit, NO_RESULTS, NO_ROUTE",
    })
    @DisplayName("카카오가 길을 주지 않으면 상태만 있고 나머지는 null이다")
    void kakaoStatuses(String mode, String kakaoStatus, String status) {
        // 카카오는 길이 없을 때 시간과 거리를 0으로 보낸다. 그대로 내보내지 않는다.
        kakao.reply(WALK, 200, "{\"route\": {\"properties\": {\"totalDistance\": 0, \"totalTime\": 0}}, \"status\": \""
                + kakaoStatus + "\"}");
        kakao.reply(TRANSIT, 200, "{\"status\": \"" + kakaoStatus + "\", \"routes\": []}");

        MvcTestResult result = travelTime(trips.token(InviteRole.VIEW), mode).exchange();

        assertThat(result).hasStatusOk();
        assertThat(result).bodyJson().isStrictlyEqualTo(
                "{\"status\": \"" + status + "\", \"seconds\": null, \"meters\": null, \"transfers\": null}");
    }

    @Test
    @DisplayName("두 좌표가 똑같으면 카카오를 부르지 않고 SAME_PLACE다")
    void samePlaceWithoutCalling() {
        MvcTestResult result = travelTime(trips.token(InviteRole.VIEW), "transit", "37.5", "127", "37.50", "127.0")
                .exchange();

        assertThat(result).hasStatusOk();
        assertThat(result).bodyJson().isStrictlyEqualTo("""
                {"status": "SAME_PLACE", "seconds": null, "meters": null, "transfers": null}
                """);
        assertThat(kakao.requests()).isEmpty();
        assertThat(calls(TravelMode.TRANSIT)).isZero();
    }

    @Test
    @DisplayName("mode나 좌표가 틀리면 400이고 카카오를 부르거나 세지 않는다")
    void validation() {
        String token = trips.token(InviteRole.EDIT);
        for (String mode : List.of("", "WALK", "car", "bicycle")) {
            assertValidation(travelTime(token, mode).exchange());
        }
        assertValidation(travelTime(token, "walk", "90.1", "127", "37", "127").exchange());
        assertValidation(travelTime(token, "walk", "37", "-181", "37", "127").exchange());
        assertValidation(travelTime(token, "walk", "37", "127", "NaN", "127").exchange());
        assertValidation(travelTime(token, "walk", "37", "127", "37", "Infinity").exchange());
        assertValidation(travelTime(token, "walk", "37", "127", "abc", "127").exchange());
        assertValidation(travelTime(token, "walk", "37", "127", "", "127").exchange());
        assertValidation(mvc.get().uri("/api/places/travel-time").header("Authorization", "Bearer " + token)
                .param("mode", "walk").param("fromLat", "37").param("fromLng", "127").param("toLat", "37.1").exchange());
        assertValidation(mvc.get().uri("/api/places/travel-time").header("Authorization", "Bearer " + token)
                .param("fromLat", "37").param("fromLng", "127").param("toLat", "37.1").param("toLng", "127").exchange());

        assertThat(kakao.requests()).isEmpty();
        assertThat(calls(TravelMode.WALK)).isZero();
    }

    @Test
    @DisplayName("토큰이 없거나 틀리면 401이다")
    void requiresToken() {
        assertThat(mvc.get().uri("/api/places/travel-time").param("mode", "walk")
                .param("fromLat", "37").param("fromLng", "127").param("toLat", "37.1").param("toLng", "127").exchange())
                .hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(travelTime("not-a-token", "walk").exchange()).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(kakao.requests()).isEmpty();
        assertThat(calls(TravelMode.WALK)).isZero();
    }

    @ParameterizedTest
    @ValueSource(strings = {"walk", "transit"})
    @DisplayName("하루 몫을 다 쓰면 429 ROUTE_QUOTA_EXCEEDED이고 카카오를 부르지 않는다. 동시에 불러도 남은 만큼만 간다")
    void dailyLimit(String mode) throws Exception {
        kakao.reply(WALK, 200, "{\"route\": {\"properties\": {\"totalDistance\": 1, \"totalTime\": 1}}, \"status\": \"OK\"}");
        kakao.reply(TRANSIT, 200, "{\"status\": \"NO_RESULTS\", \"routes\": []}");
        String token = trips.token(InviteRole.VIEW);
        setCalls(DAILY_LIMIT - 5);

        List<Future<Integer>> results = new ArrayList<>();
        try (ExecutorService pool = Executors.newFixedThreadPool(8)) {
            for (int i = 0; i < 24; i++) {
                results.add(pool.submit(() -> travelTime(token, mode).exchange().getResponse().getStatus()));
            }
        }
        List<Integer> statuses = new ArrayList<>();
        for (Future<Integer> result : results) {
            statuses.add(result.get());
        }

        assertThat(statuses).containsOnly(200, 429);
        assertThat(statuses).filteredOn(status -> status == 200).hasSize(5);
        assertThat(kakao.requests()).hasSize(5);
        assertThat(travelTime(token, mode).exchange())
                .hasStatus(HttpStatus.TOO_MANY_REQUESTS)
                .hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .bodyJson().extractingPath("$.code").isEqualTo("ROUTE_QUOTA_EXCEEDED");
        // 다른 종류는 남아 있다.
        assertThat(travelTime(token, mode.equals("walk") ? "transit" : "walk").exchange()).hasStatusOk();
    }

    @Test
    @DisplayName("카카오가 실패하거나 약속과 다르게 답하면 502 KAKAO_UNAVAILABLE이다. 부른 것은 센 채로 둔다")
    void kakaoFailures() {
        String token = trips.token(InviteRole.EDIT);
        List<String> walks = List.of(
                "{}",
                "{\"status\": \"SOMETHING_NEW\"}",
                "{\"status\": \"OK\"}",
                "{\"status\": \"OK\", \"route\": {}}",
                "{\"status\": \"OK\", \"route\": {\"properties\": {\"totalTime\": 10}}}",
                "{\"status\": \"OK\", \"route\": {\"properties\": {\"totalTime\": -1, \"totalDistance\": 10}}}",
                "not-json");
        for (String body : walks) {
            kakao.reply(WALK, 200, body);
            assertKakaoUnavailable(travelTime(token, "walk").exchange());
        }
        kakao.reply(WALK, 500, "{\"msg\": \"kakao-body-must-not-leak\"}");
        assertKakaoUnavailable(travelTime(token, "walk").exchange());
        // 카카오의 하루 한도를 먼저 넘었다(다른 서버가 같은 키를 쓸 때).
        kakao.reply(WALK, 400, "{\"code\": -10, \"msg\": \"kakao-body-must-not-leak\"}");
        assertKakaoUnavailable(travelTime(token, "walk").exchange());
        assertThat(calls(TravelMode.WALK)).isEqualTo(walks.size() + 2);

        List<String> transits = List.of(
                "{}",
                "{\"status\": \"OK\"}",
                "{\"status\": \"OK\", \"routes\": []}",
                "{\"status\": \"OK\", \"routes\": [{}]}",
                "{\"status\": \"OK\", \"routes\": [{\"properties\": {\"totalTime\": 10, \"totalDistance\": 10}}]}");
        for (String body : transits) {
            kakao.reply(TRANSIT, 200, body);
            assertKakaoUnavailable(travelTime(token, "transit").exchange());
        }
    }

    @Test
    @DisplayName("카카오가 3초 안에 답하지 않으면 502다")
    void timeout() {
        kakao.hang(TRANSIT);
        long started = System.nanoTime();

        MvcTestResult result = travelTime(trips.token(InviteRole.EDIT), "transit").exchange();

        assertKakaoUnavailable(result);
        assertThat((System.nanoTime() - started) / 1_000_000).isBetween(2_500L, 10_000L);
    }

    @Test
    @DisplayName("좌표와 카카오 응답을 DB와 로그에 남기지 않는다. 실패했을 때도 그렇다")
    void keepsNothing(CapturedOutput output) {
        String token = trips.token(InviteRole.EDIT);
        kakao.reply(WALK, 500, "{\"msg\": \"kakao-body-must-not-leak\"}");
        travelTime(token, "walk", "37.123456", "127.654321", "37.223344", "127.998877").exchange();
        kakao.reply(WALK, 200, "{\"status\": \"kakao-body-must-not-leak\"}");
        travelTime(token, "walk", "37.123456", "127.654321", "37.223344", "127.998877").exchange();

        assertThat(output.getAll()).contains("카카오 로컬 API walk 실패")
                .doesNotContain("37.123456", "127.654321", "37.223344", "127.998877", "kakao-body-must-not-leak",
                        ApiIntegrationTest.KAKAO_CLIENT_ID);
        assertThat(jdbc.sql("""
                        select column_name from information_schema.columns
                         where table_schema = 'public' and table_name = 'route_call_count'
                        """).query(String.class).list())
                .containsExactlyInAnyOrder("day", "mode", "calls");
    }

    @Test
    @DisplayName("부른 횟수를 Prometheus가 종류마다 긁어 간다")
    void exposesCallCount() {
        assertThat(mvc.get().uri("/actuator/prometheus"))
                .hasStatusOk()
                .bodyText()
                .contains("tripcanvas_kakao_route_calls_total{mode=\"walk\"}",
                        "tripcanvas_kakao_route_calls_total{mode=\"transit\"}");
    }

    private MockMvcRequestBuilder travelTime(String token, String mode) {
        return travelTime(token, mode, "37.5547", "126.9706", "37.5666", "126.9784");
    }

    private MockMvcRequestBuilder travelTime(String token, String mode,
            String fromLat, String fromLng, String toLat, String toLng) {
        return mvc.get().uri("/api/places/travel-time").header("Authorization", "Bearer " + token)
                .param("mode", mode)
                .param("fromLat", fromLat).param("fromLng", fromLng)
                .param("toLat", toLat).param("toLng", toLng);
    }

    /** 오늘 부른 횟수를 정한다. 테스트하는 사이 자정이 지나도 되게 내일도 같이 정한다. */
    private void setCalls(int calls) {
        LocalDate today = LocalDate.now(RouteCallLimit.SEOUL);
        for (LocalDate day : List.of(today, today.plusDays(1))) {
            for (TravelMode mode : TravelMode.values()) {
                jdbc.sql("""
                                insert into route_call_count (day, mode, calls) values (?, ?, ?)
                                on conflict (day, mode) do update set calls = excluded.calls
                                """)
                        .param(day).param(mode.label()).param(calls).update();
            }
        }
    }

    private int calls(TravelMode mode) {
        LocalDate today = LocalDate.now(RouteCallLimit.SEOUL);
        return jdbc.sql("select sum(calls) from route_call_count where mode = ? and day between ? and ?")
                .param(mode.label()).param(today.minusDays(1)).param(today.plusDays(1))
                .query(Integer.class).single();
    }

    private static void assertValidation(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(result).bodyJson().extractingPath("$.code").isEqualTo("VALIDATION");
    }

    private static void assertKakaoUnavailable(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.BAD_GATEWAY);
        assertThat(result).bodyJson().extractingPath("$.code").isEqualTo("KAKAO_UNAVAILABLE");
        assertThat(TestSupport.body(result)).doesNotContain("kakao-body-must-not-leak");
    }
}
