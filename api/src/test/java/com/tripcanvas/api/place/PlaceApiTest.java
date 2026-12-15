package com.tripcanvas.api.place;

import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.FakeKakaoLocalServer;
import com.tripcanvas.api.TestSupport;
import com.tripcanvas.api.TestTrips;
import com.tripcanvas.api.invite.InviteRole;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MockMvcTester.MockMvcRequestBuilder;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

@ApiIntegrationTest
@ExtendWith(OutputCaptureExtension.class)
class PlaceApiTest {

    private static final String KEYWORD = "/v2/local/search/keyword.json";
    private static final String COORD = "/v2/local/geo/coord2address.json";

    /** 카카오 응답에만 있는 글. 오류 응답과 로그에 새면 안 된다. */
    private static final String KAKAO_BODY_MARKER = "kakao-body-must-not-leak";

    @Autowired
    MockMvcTester mvc;

    @Autowired
    FakeKakaoLocalServer kakao;

    @Autowired
    TestTrips trips;

    @BeforeEach
    @AfterEach
    void resetKakao() {
        kakao.reset();
    }

    // --- 장소 검색 ---

    @Test
    @DisplayName("검색: KakaoAK 헤더와 query·page·size=15·sort=accuracy를 보낸다. 검색어는 앞뒤 공백만 지운다")
    void searchSendsKakaoRequest() {
        kakao.reply(KEYWORD, 200, keywordBody(true));

        MvcTestResult result = search(editToken()).param("query", "  부산 & 맛집+카페=1  ").param("page", "2")
                .exchange();

        assertThat(result).hasStatusOk();
        assertThat(kakao.requests()).singleElement().satisfies(request -> {
            assertThat(request.method()).isEqualTo("GET");
            assertThat(request.path()).isEqualTo(KEYWORD);
            assertThat(request.authorization()).isEqualTo("KakaoAK " + ApiIntegrationTest.KAKAO_CLIENT_ID);
            assertThat(request.query()).isEqualTo(Map.of(
                    "query", "부산 & 맛집+카페=1",
                    "page", "2",
                    "size", "15",
                    "sort", "accuracy"));
        });
    }

    @Test
    @DisplayName("검색: 중심 좌표가 있으면 x=경도, y=위도를 더 보낸다. 정확도 순이고 radius는 보내지 않는다")
    void searchNearSendsCenter() {
        kakao.reply(KEYWORD, 200, keywordBody(true));

        assertThat(search(editToken()).param("query", "스타벅스").param("page", "3")
                .param("lat", "35.1586").param("lng", "1.29e2").exchange()).hasStatusOk();

        assertThat(kakao.requests()).singleElement()
                .satisfies(request -> assertThat(request.query()).isEqualTo(Map.of(
                        "query", "스타벅스",
                        "page", "3",
                        "size", "15",
                        "sort", "accuracy",
                        "x", "129",
                        "y", "35.1586")));
    }

    @Test
    @DisplayName("검색: 중심 좌표가 하나만 오거나 범위 밖이거나 숫자가 아니면 400이고 카카오를 부르지 않는다")
    void searchNearValidation() {
        String token = editToken();
        assertValidationError(search(token).param("query", "해운대").param("lat", "35").exchange());
        assertValidationError(search(token).param("query", "해운대").param("lng", "129").exchange());
        assertValidationError(search(token).param("query", "해운대").param("lat", "").param("lng", "129").exchange());
        assertValidationError(search(token).param("query", "해운대").param("lat", "90.1").param("lng", "129").exchange());
        assertValidationError(search(token).param("query", "해운대").param("lat", "35").param("lng", "-181").exchange());
        assertValidationError(search(token).param("query", "해운대").param("lat", "NaN").param("lng", "129").exchange());
        assertValidationError(search(token).param("query", "해운대").param("lat", "abc").param("lng", "129").exchange());
        assertThat(kakao.requests()).isEmpty();
    }

    @Test
    @DisplayName("검색: page가 없으면 1쪽이다")
    void searchDefaultsToFirstPage() {
        kakao.reply(KEYWORD, 200, keywordBody(true));

        assertThat(search(editToken()).param("query", "해운대").exchange()).hasStatusOk();

        assertThat(kakao.requests()).singleElement()
                .satisfies(request -> assertThat(request.query()).containsEntry("page", "1"));
    }

    @Test
    @DisplayName("검색: 카카오 필드를 옮기고, 빈 문자열은 null, 좌표는 숫자, meta.is_end는 isEnd다")
    void searchMapsFields() {
        kakao.reply(KEYWORD, 200, """
                {
                  "meta": {"total_count": 120, "pageable_count": 45, "is_end": false,
                           "same_name": {"region": [], "keyword": "해운대 맛집", "selected_region": ""}},
                  "documents": [
                    {
                      "id": "26338954",
                      "place_name": "해운대 암소갈비집",
                      "category_name": "음식점 > 한식 > 육류,고기",
                      "category_group_code": "FD6",
                      "category_group_name": "음식점",
                      "phone": "051-746-0033",
                      "address_name": "부산 해운대구 중동 1225-1",
                      "road_address_name": "부산 해운대구 중동2로10번길 32-10",
                      "x": "129.16302385778",
                      "y": "35.16343318624",
                      "place_url": "http://place.map.kakao.com/26338954",
                      "distance": ""
                    },
                    {
                      "id": "8132917",
                      "place_name": "이름 없는 포장마차",
                      "category_name": "",
                      "category_group_code": "",
                      "category_group_name": "",
                      "phone": "",
                      "address_name": "부산 해운대구 우동 1394",
                      "road_address_name": "",
                      "x": "129.1604",
                      "y": "35.1587",
                      "place_url": "http://place.map.kakao.com/8132917",
                      "distance": ""
                    }
                  ]
                }
                """);

        MvcTestResult result = search(editToken()).param("query", "해운대 맛집").exchange();

        assertThat(result).hasStatusOk().hasContentTypeCompatibleWith(MediaType.APPLICATION_JSON);
        assertThat(result).bodyJson().isStrictlyEqualTo("""
                {
                  "places": [
                    {
                      "placeId": "26338954",
                      "name": "해운대 암소갈비집",
                      "category": "음식점 > 한식 > 육류,고기",
                      "address": "부산 해운대구 중동 1225-1",
                      "roadAddress": "부산 해운대구 중동2로10번길 32-10",
                      "phone": "051-746-0033",
                      "lat": 35.16343318624,
                      "lng": 129.16302385778,
                      "placeUrl": "http://place.map.kakao.com/26338954"
                    },
                    {
                      "placeId": "8132917",
                      "name": "이름 없는 포장마차",
                      "category": null,
                      "address": "부산 해운대구 우동 1394",
                      "roadAddress": null,
                      "phone": null,
                      "lat": 35.1587,
                      "lng": 129.1604,
                      "placeUrl": "http://place.map.kakao.com/8132917"
                    }
                  ],
                  "isEnd": false
                }
                """);
    }

    @Test
    @DisplayName("검색: 결과가 없고 마지막 쪽이면 빈 목록과 isEnd: true다")
    void searchEmptyLastPage() {
        kakao.reply(KEYWORD, 200, keywordBody(true));

        MvcTestResult result = search(editToken()).param("query", "없는 장소").param("page", "3").exchange();

        assertThat(result).hasStatusOk();
        assertThat(result).bodyJson().isStrictlyEqualTo("""
                {"places": [], "isEnd": true}
                """);
    }

    @Test
    @DisplayName("검색 입력 규칙: 빈 검색어, 101자, page 0과 4, 숫자가 아닌 page, 검색어 없음은 400이고 카카오를 부르지 않는다")
    void searchValidation() {
        String token = editToken();
        assertValidationError(search(token).param("query", "").exchange());
        assertValidationError(search(token).param("query", "   ").exchange());
        assertValidationError(search(token).param("query", "가".repeat(101)).exchange());
        assertValidationError(search(token).param("query", "해운대").param("page", "0").exchange());
        assertValidationError(search(token).param("query", "해운대").param("page", "4").exchange());
        assertValidationError(search(token).param("query", "해운대").param("page", "abc").exchange());
        assertValidationError(search(token).exchange());
        assertThat(kakao.requests()).isEmpty();

        kakao.reply(KEYWORD, 200, keywordBody(true));
        assertThat(search(token).param("query", " " + "가".repeat(100) + " ").param("page", "3").exchange())
                .hasStatusOk();
        assertThat(search(token).param("query", "가").param("page", "1").exchange()).hasStatusOk();
    }

    // --- 주소 찾기 ---

    @Test
    @DisplayName("주소: KakaoAK 헤더와 x=경도, y=위도를 보내고 지번·도로명 주소를 돌려준다")
    void addressSendsKakaoRequest() {
        kakao.reply(COORD, 200, """
                {
                  "meta": {"total_count": 1},
                  "documents": [
                    {
                      "road_address": {"address_name": "서울특별시 중구 세종대로 110", "building_name": "서울특별시청",
                                       "zone_no": "04524"},
                      "address": {"address_name": "서울 중구 태평로1가 31", "region_1depth_name": "서울"}
                    }
                  ]
                }
                """);

        MvcTestResult result = address(editToken()).param("lat", "37.5666805").param("lng", "126.9784147")
                .exchange();

        assertThat(result).hasStatusOk();
        assertThat(result).bodyJson().isStrictlyEqualTo("""
                {"address": "서울 중구 태평로1가 31", "roadAddress": "서울특별시 중구 세종대로 110"}
                """);
        assertThat(kakao.requests()).singleElement().satisfies(request -> {
            assertThat(request.method()).isEqualTo("GET");
            assertThat(request.path()).isEqualTo(COORD);
            assertThat(request.authorization()).isEqualTo("KakaoAK " + ApiIntegrationTest.KAKAO_CLIENT_ID);
            assertThat(request.query()).isEqualTo(Map.of("x", "126.9784147", "y", "37.5666805"));
        });
    }

    @Test
    @DisplayName("주소: 좌표는 지수 표기 없이 보낸다")
    void addressSendsPlainNumbers() {
        kakao.reply(COORD, 200, "{\"meta\": {\"total_count\": 0}, \"documents\": []}");

        assertThat(address(editToken()).param("lat", "1e-5").param("lng", "-180").exchange()).hasStatusOk();

        assertThat(kakao.requests()).singleElement()
                .satisfies(request -> assertThat(request.query()).isEqualTo(Map.of("x", "-180", "y", "0.00001")));
    }

    @Test
    @DisplayName("주소: 도로명 주소가 없으면 roadAddress가 null이다. 빈 문자열도 null이다")
    void addressWithoutRoadAddress() {
        kakao.reply(COORD, 200, """
                {"meta": {"total_count": 1},
                 "documents": [{"road_address": null, "address": {"address_name": "제주특별자치도 서귀포시 성산읍 성산리 1"}}]}
                """);
        assertThat(address(editToken()).param("lat", "33.458").param("lng", "126.942").exchange()).bodyJson()
                .isStrictlyEqualTo("""
                        {"address": "제주특별자치도 서귀포시 성산읍 성산리 1", "roadAddress": null}
                        """);

        kakao.reply(COORD, 200, """
                {"meta": {"total_count": 1},
                 "documents": [{"road_address": {"address_name": ""}, "address": {"address_name": " "}}]}
                """);
        assertThat(address(editToken()).param("lat", "33.458").param("lng", "126.942").exchange()).bodyJson()
                .isStrictlyEqualTo("""
                        {"address": null, "roadAddress": null}
                        """);
    }

    @Test
    @DisplayName("주소: 바다처럼 문서가 없으면 200에 둘 다 null이다")
    void addressWithoutDocuments() {
        kakao.reply(COORD, 200, "{\"meta\": {\"total_count\": 0}, \"documents\": []}");

        MvcTestResult result = address(editToken()).param("lat", "34.0").param("lng", "128.5").exchange();

        assertThat(result).hasStatusOk();
        assertThat(result).bodyJson().isStrictlyEqualTo("""
                {"address": null, "roadAddress": null}
                """);
    }

    @Test
    @DisplayName("주소 입력 규칙: 위도 91·-91, 경도 181, 숫자가 아닌 값, NaN, 빠진 값은 400이고 카카오를 부르지 않는다")
    void addressValidation() {
        String token = editToken();
        assertValidationError(address(token).param("lat", "91").param("lng", "127").exchange());
        assertValidationError(address(token).param("lat", "-91").param("lng", "127").exchange());
        assertValidationError(address(token).param("lat", "37").param("lng", "181").exchange());
        assertValidationError(address(token).param("lat", "37").param("lng", "-180.1").exchange());
        assertValidationError(address(token).param("lat", "abc").param("lng", "127").exchange());
        assertValidationError(address(token).param("lat", "NaN").param("lng", "127").exchange());
        assertValidationError(address(token).param("lat", "37").param("lng", "Infinity").exchange());
        assertValidationError(address(token).param("lat", "37").exchange());
        assertValidationError(address(token).param("lat", "").param("lng", "127").exchange());
        assertThat(kakao.requests()).isEmpty();

        kakao.reply(COORD, 200, "{\"meta\": {\"total_count\": 0}, \"documents\": []}");
        assertThat(address(token).param("lat", "90").param("lng", "180").exchange()).hasStatusOk();
        assertThat(address(token).param("lat", "-90").param("lng", "-180").exchange()).hasStatusOk();
    }

    // --- 인증 ---

    @Test
    @DisplayName("토큰이 없거나 틀리면 401이고 카카오를 부르지 않는다")
    void requiresParticipantToken() {
        assertUnauthorized(mvc.get().uri("/api/places/search").param("query", "해운대").exchange());
        assertUnauthorized(mvc.get().uri("/api/places/address").param("lat", "37").param("lng", "127").exchange());
        assertUnauthorized(search("not-a-token").param("query", "해운대").exchange());
        assertUnauthorized(address("not-a-token").param("lat", "37").param("lng", "127").exchange());
        assertThat(kakao.requests()).isEmpty();
    }

    @Test
    @DisplayName("로그인 세션만으로는 부를 수 없다. 참여자 토큰 체인이다")
    void sessionIsNotEnough() {
        OAuth2User user = TestSupport.kakaoUser(TestSupport.newKakaoId(), "진수");
        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(new OAuth2AuthenticationToken(user, user.getAuthorities(), "kakao"));
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY, context);

        assertThat(mvc.get().uri("/api/me").session(session)).hasStatusOk();
        assertUnauthorized(mvc.get().uri("/api/places/search").param("query", "해운대").session(session).exchange());
        assertUnauthorized(mvc.get().uri("/api/places/address").param("lat", "37").param("lng", "127")
                .session(session).exchange());
        assertThat(kakao.requests()).isEmpty();
    }

    @Test
    @DisplayName("보기 권한 토큰도 검색과 주소 찾기를 부를 수 있다")
    void viewTokenAllowed() {
        kakao.reply(KEYWORD, 200, keywordBody(true));
        kakao.reply(COORD, 200, "{\"meta\": {\"total_count\": 0}, \"documents\": []}");
        String token = trips.token(InviteRole.VIEW);

        assertThat(search(token).param("query", "해운대").exchange()).hasStatusOk();
        assertThat(address(token).param("lat", "37").param("lng", "127").exchange()).hasStatusOk();
    }

    // --- 카카오 실패 ---

    @Test
    @DisplayName("카카오가 500이면 502 KAKAO_UNAVAILABLE이고, 오류 응답과 로그에 키와 카카오 본문이 없다")
    void kakaoServerError(CapturedOutput output) {
        kakao.reply(KEYWORD, 500, "{\"msg\": \"" + KAKAO_BODY_MARKER + "\", \"code\": -1}");
        kakao.reply(COORD, 500, "{\"msg\": \"" + KAKAO_BODY_MARKER + "\", \"code\": -1}");

        assertKakaoUnavailable(search(editToken()).param("query", "해운대").exchange());
        assertKakaoUnavailable(address(editToken()).param("lat", "37").param("lng", "127").exchange());

        assertThat(output.getAll())
                .contains("카카오 로컬 API keyword 실패: 상태 500")
                .doesNotContain(KAKAO_BODY_MARKER)
                .doesNotContain(ApiIntegrationTest.KAKAO_CLIENT_ID);
    }

    @Test
    @DisplayName("카카오 한도를 넘으면(400 -10, 429) 502 KAKAO_UNAVAILABLE이다")
    void kakaoQuotaExceeded() {
        kakao.reply(KEYWORD, 400, "{\"code\": -10, \"msg\": \"" + KAKAO_BODY_MARKER + "\"}");
        assertKakaoUnavailable(search(editToken()).param("query", "해운대").exchange());

        kakao.reply(KEYWORD, 429, "{\"msg\": \"" + KAKAO_BODY_MARKER + "\"}");
        assertKakaoUnavailable(search(editToken()).param("query", "해운대").exchange());
    }

    @Test
    @DisplayName("카카오가 약속과 다른 모양으로 답하면 502 KAKAO_UNAVAILABLE이다")
    void kakaoMalformedResponse() {
        kakao.reply(KEYWORD, 200, "<html>" + KAKAO_BODY_MARKER + "</html>");
        assertKakaoUnavailable(search(editToken()).param("query", "해운대").exchange());

        kakao.reply(KEYWORD, 200, """
                {"meta": {"is_end": true}, "documents": [{"id": "1", "place_name": "좌표 없음", "x": "", "y": "37"}]}
                """);
        assertKakaoUnavailable(search(editToken()).param("query", "해운대").exchange());
    }

    @Test
    @DisplayName("카카오가 3초 안에 답하지 않으면 502 KAKAO_UNAVAILABLE이다")
    void kakaoTimeout(CapturedOutput output) {
        kakao.hang(KEYWORD);

        long started = System.nanoTime();
        MvcTestResult result = search(editToken()).param("query", "해운대").exchange();
        Duration elapsed = Duration.ofNanos(System.nanoTime() - started);

        assertKakaoUnavailable(result);
        assertThat(elapsed).isBetween(Duration.ofMillis(2900), Duration.ofSeconds(8));
        assertThat(output.getAll()).contains("카카오 로컬 API keyword 실패: ")
                .doesNotContain(ApiIntegrationTest.KAKAO_CLIENT_ID);
    }

    // --- 도우미 ---

    private String editToken() {
        return trips.token(InviteRole.EDIT);
    }

    private MockMvcRequestBuilder search(String token) {
        return mvc.get().uri("/api/places/search").header("Authorization", "Bearer " + token);
    }

    private MockMvcRequestBuilder address(String token) {
        return mvc.get().uri("/api/places/address").header("Authorization", "Bearer " + token);
    }

    private static String keywordBody(boolean isEnd) {
        return "{\"meta\": {\"total_count\": 0, \"pageable_count\": 0, \"is_end\": " + isEnd
                + "}, \"documents\": []}";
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

    private static void assertKakaoUnavailable(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.BAD_GATEWAY)
                .hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .bodyJson().extractingPath("$.code").isEqualTo("KAKAO_UNAVAILABLE");
        assertThat(TestSupport.body(result))
                .doesNotContain(ApiIntegrationTest.KAKAO_CLIENT_ID)
                .doesNotContain(KAKAO_BODY_MARKER)
                .doesNotContain("KakaoAK");
    }
}
