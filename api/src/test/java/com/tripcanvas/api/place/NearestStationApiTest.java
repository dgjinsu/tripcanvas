package com.tripcanvas.api.place;

import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.FakeKakaoLocalServer;
import com.tripcanvas.api.auth.ParticipantTokens;
import com.tripcanvas.api.invite.InviteRole;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MockMvcTester.MockMvcRequestBuilder;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** {@code GET /api/places/nearest-station}. 카카오 카테고리 검색(지하철역)을 {@code FakeKakaoLocalServer}가 흉내 낸다. */
@ApiIntegrationTest
class NearestStationApiTest {

    private static final String CATEGORY = "/v2/local/search/category.json";

    @Autowired
    MockMvcTester mvc;

    @Autowired
    FakeKakaoLocalServer kakao;

    @Autowired
    ParticipantTokens tokens;

    @BeforeEach
    @AfterEach
    void resetKakao() {
        kakao.reset();
    }

    @Test
    @DisplayName("지하철역(SW8)을 좌표에서 가까운 순으로 하나, 반경 5km 안에서 찾는다. 이름, 직선 거리, 걸어서 걸리는 시간을 준다")
    void findsNearestStation() {
        kakao.reply(CATEGORY, 200, """
                {"meta": {"total_count": 3, "pageable_count": 3, "is_end": false},
                 "documents": [{
                   "id": "21160803", "place_name": "해운대역 2호선", "category_name": "교통,수송 > 지하철,전철 > 부산2호선",
                   "category_group_code": "SW8", "category_group_name": "지하철역", "phone": "",
                   "address_name": "부산 해운대구 우동 627-1", "road_address_name": "부산 해운대구 해운대로 지하 626",
                   "x": "129.15880376868", "y": "35.163538823094", "place_url": "http://place.map.kakao.com/21160803",
                   "distance": "412"}]}
                """);

        MvcTestResult result = nearest(viewToken()).param("lat", "35.1631").param("lng", "129.1635").exchange();

        assertThat(result).hasStatusOk();
        // 412m × 1.3 ÷ 67 = 7.99 → 8분
        assertThat(result).bodyJson().isStrictlyEqualTo("""
                {"name": "해운대역 2호선", "distance": 412, "walkMinutes": 8}
                """);
        assertThat(kakao.requests()).singleElement().satisfies(request -> {
            assertThat(request.path()).isEqualTo(CATEGORY);
            assertThat(request.authorization()).isEqualTo("KakaoAK " + ApiIntegrationTest.KAKAO_CLIENT_ID);
            assertThat(request.query()).isEqualTo(Map.of(
                    "category_group_code", "SW8",
                    "x", "129.1635",
                    "y", "35.1631",
                    "radius", "5000",
                    "sort", "distance",
                    "size", "1"));
        });
    }

    @Test
    @DisplayName("반경 안에 역이 없으면 셋 다 null이다")
    void noStationNearby() {
        kakao.reply(CATEGORY, 200, "{\"meta\": {\"total_count\": 0, \"is_end\": true}, \"documents\": []}");

        assertThat(nearest(editToken()).param("lat", "33.458").param("lng", "126.942").exchange()).bodyJson()
                .isStrictlyEqualTo("""
                        {"name": null, "distance": null, "walkMinutes": null}
                        """);
    }

    @Test
    @DisplayName("거리가 없으면 두 좌표로 직선 거리를 계산하고, 아주 가까워도 걷는 시간은 1분이다")
    void computesDistanceWhenMissing() {
        kakao.reply(CATEGORY, 200, """
                {"meta": {"is_end": true}, "documents": [
                  {"id": "1", "place_name": "서울역 1호선", "x": "126.9720", "y": "37.5560", "distance": ""}]}
                """);

        MvcTestResult result = nearest(editToken()).param("lat", "37.5560").param("lng", "126.9720").exchange();

        assertThat(result).bodyJson().isStrictlyEqualTo("""
                {"name": "서울역 1호선", "distance": 0, "walkMinutes": 1}
                """);

        kakao.reply(CATEGORY, 200, """
                {"meta": {"is_end": true}, "documents": [
                  {"id": "1", "place_name": "서울역 1호선", "x": "126.9720", "y": "37.5650"}]}
                """);
        // 위도 0.009도 ≈ 1,001m → 1001 × 1.3 ÷ 67 = 19.4 → 20분
        assertThat(nearest(editToken()).param("lat", "37.5560").param("lng", "126.9720").exchange()).bodyJson()
                .isStrictlyEqualTo("""
                        {"name": "서울역 1호선", "distance": 1001, "walkMinutes": 20}
                        """);
    }

    @Test
    @DisplayName("걷는 시간 식: ⌈거리 × 1.3 ÷ 67⌉, 최소 1분")
    void walkingFormula() {
        assertThat(WalkingTime.minutes(0)).isEqualTo(1);
        assertThat(WalkingTime.minutes(51)).isEqualTo(1);
        assertThat(WalkingTime.minutes(52)).isEqualTo(2);
        assertThat(WalkingTime.minutes(1000)).isEqualTo(20);
        assertThat(WalkingTime.minutes(5000)).isEqualTo(98);
    }

    @Test
    @DisplayName("좌표 규칙에 어긋나면 400이고 카카오를 부르지 않는다")
    void validation() {
        String token = editToken();
        assertValidation(nearest(token).param("lat", "91").param("lng", "127").exchange());
        assertValidation(nearest(token).param("lat", "37").param("lng", "181").exchange());
        assertValidation(nearest(token).param("lat", "NaN").param("lng", "127").exchange());
        assertValidation(nearest(token).param("lat", "37").exchange());
        assertThat(kakao.requests()).isEmpty();
    }

    @Test
    @DisplayName("토큰이 없으면 401이다")
    void requiresToken() {
        assertThat(mvc.get().uri("/api/places/nearest-station").param("lat", "37").param("lng", "127").exchange())
                .hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(kakao.requests()).isEmpty();
    }

    @Test
    @DisplayName("카카오가 실패하거나, 이름이 없거나, 좌표가 이상하면 502 KAKAO_UNAVAILABLE이다")
    void kakaoFailures() {
        kakao.reply(CATEGORY, 500, "{\"msg\": \"kakao-body-must-not-leak\"}");
        assertKakaoUnavailable(nearest(editToken()).param("lat", "37").param("lng", "127").exchange());

        kakao.reply(CATEGORY, 200, "{\"documents\": [{\"place_name\": \"\", \"x\": \"127\", \"y\": \"37\", \"distance\": \"3\"}]}");
        assertKakaoUnavailable(nearest(editToken()).param("lat", "37").param("lng", "127").exchange());

        kakao.reply(CATEGORY, 200, "{\"documents\": [{\"place_name\": \"역\", \"x\": \"abc\", \"y\": \"37\"}]}");
        assertKakaoUnavailable(nearest(editToken()).param("lat", "37").param("lng", "127").exchange());
    }

    private String editToken() {
        return tokens.issue(UUID.randomUUID(), UUID.randomUUID(), InviteRole.EDIT);
    }

    private String viewToken() {
        return tokens.issue(UUID.randomUUID(), UUID.randomUUID(), InviteRole.VIEW);
    }

    private MockMvcRequestBuilder nearest(String token) {
        return mvc.get().uri("/api/places/nearest-station").header("Authorization", "Bearer " + token);
    }

    private static void assertValidation(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(result).bodyJson().extractingPath("$.code").isEqualTo("VALIDATION");
    }

    private static void assertKakaoUnavailable(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.BAD_GATEWAY);
        assertThat(result).bodyJson().extractingPath("$.code").isEqualTo("KAKAO_UNAVAILABLE");
        assertThat(com.tripcanvas.api.TestSupport.body(result)).doesNotContain("kakao-body-must-not-leak");
    }
}
