package com.tripcanvas.api.place;

import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.FakeKakaoLocalServer;
import com.tripcanvas.api.TestSupport;
import com.tripcanvas.api.TestTrips;
import com.tripcanvas.api.invite.InviteRole;
import java.time.Duration;
import java.util.Map;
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
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MockMvcTester.MockMvcRequestBuilder;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** 해외 장소 검색과 주소 찾기(결정 0087). Photon은 가짜 서버가 흉내 낸다. */
@ApiIntegrationTest
@ExtendWith(OutputCaptureExtension.class)
class WorldPlaceApiTest {

    private static final String SEARCH = "/api";
    private static final String REVERSE = "/reverse";

    /** Photon 응답에만 있는 글. 오류 응답과 로그에 새면 안 된다. */
    private static final String BODY_MARKER = "photon-body-must-not-leak";

    @Autowired
    MockMvcTester mvc;

    @Autowired
    FakeKakaoLocalServer photon;

    @Autowired
    TestTrips trips;

    @BeforeEach
    @AfterEach
    void resetPhoton() {
        photon.reset();
    }

    // --- 검색 ---

    @Test
    @DisplayName("검색: q·limit=15·lang=en을 보내고 키 없이 우리 이름의 User-Agent를 싣는다. 검색어는 앞뒤 공백만 지운다")
    void searchSendsPhotonRequest() {
        photon.reply(SEARCH, 200, emptyBody());

        assertThat(search(editToken()).param("query", "  Osaka & 551+Horai=1  ").exchange()).hasStatusOk();

        assertThat(photon.requests()).singleElement().satisfies(request -> {
            assertThat(request.method()).isEqualTo("GET");
            assertThat(request.path()).isEqualTo(SEARCH);
            assertThat(request.authorization()).isNull();
            assertThat(request.userAgent()).isEqualTo(PhotonClient.USER_AGENT);
            assertThat(request.query()).isEqualTo(Map.of(
                    "q", "Osaka & 551+Horai=1",
                    "limit", "15",
                    "lang", "en"));
        });
    }

    @Test
    @DisplayName("검색: 가까운 자리가 있으면 lat·lon·zoom을 더 보낸다. zoom이 없으면 10이다. 좌표는 지수 표기 없이 보낸다")
    void searchNearSendsBias() {
        photon.reply(SEARCH, 200, emptyBody());

        assertThat(search(editToken()).param("query", "ramen").param("lat", "34.6937").param("lng", "1.355e2")
                .param("zoom", "14").exchange()).hasStatusOk();
        assertThat(search(editToken()).param("query", "ramen").param("lat", "-33.86").param("lng", "151.2")
                .exchange()).hasStatusOk();

        assertThat(photon.requests()).extracting(FakeKakaoLocalServer.Request::query).containsExactly(
                Map.of("q", "ramen", "limit", "15", "lang", "en", "lat", "34.6937", "lon", "135.5", "zoom", "14"),
                Map.of("q", "ramen", "limit", "15", "lang", "en", "lat", "-33.86", "lon", "151.2", "zoom", "10"));
    }

    @Test
    @DisplayName("검색: OSM id, 이름, 한국어 종류, 주소, 좌표, 나라를 옮긴다. id·좌표·이름이 없는 결과는 뺀다")
    void searchMapsFields() {
        photon.reply(SEARCH, 200, """
                {"type": "FeatureCollection", "features": [
                  {"type": "Feature", "geometry": {"type": "Point", "coordinates": [135.5023, 34.6687]},
                   "properties": {"osm_type": "N", "osm_id": 2345678901, "osm_key": "amenity", "osm_value": "restaurant",
                     "name": "Ichiran Dotonbori", "housenumber": "7-18", "street": "Sennichimae",
                     "district": "Chuo Ward", "city": "Osaka", "state": "Osaka Prefecture", "country": "Japan",
                     "countrycode": "JP", "extent": [1, 2, 3, 4]}},
                  {"type": "Feature", "geometry": {"type": "Point", "coordinates": [135.4959, 34.7025]},
                   "properties": {"osm_type": "W", "osm_id": 42, "osm_key": "railway", "osm_value": "station",
                     "name": "Osaka", "city": "Osaka", "country": "Japan", "countrycode": "JP"}},
                  {"type": "Feature", "geometry": {"type": "Point", "coordinates": [135.5, 34.6]},
                   "properties": {"osm_type": "R", "osm_id": 7, "osm_key": "made_up", "osm_value": "thing",
                     "street": "Midosuji", "housenumber": "1", "country": "Japan", "countrycode": "JP"}},
                  {"type": "Feature", "geometry": {"type": "Point", "coordinates": [135.5, 34.6]},
                   "properties": {"osm_type": "N", "name": "id 없음"}},
                  {"type": "Feature", "geometry": {"type": "Point", "coordinates": [135.5]},
                   "properties": {"osm_type": "N", "osm_id": 9, "name": "좌표 하나"}},
                  {"type": "Feature", "geometry": {"type": "Point", "coordinates": [200, 34.6]},
                   "properties": {"osm_type": "N", "osm_id": 10, "name": "경도 밖"}},
                  {"type": "Feature", "geometry": {"type": "Point", "coordinates": [135.5, 34.6]},
                   "properties": {"osm_type": "X", "osm_id": 11, "name": "모르는 종류"}},
                  {"type": "Feature", "geometry": {"type": "Point", "coordinates": [135.5, 34.6]},
                   "properties": {"osm_type": "N", "osm_id": 12, "name": "  "}}
                ]}
                """);

        MvcTestResult result = search(editToken()).param("query", "osaka").exchange();

        assertThat(result).hasStatusOk().bodyJson().isStrictlyEqualTo("""
                {"places": [
                  {"osmId": "node/2345678901", "name": "Ichiran Dotonbori", "category": "음식점",
                   "address": "Sennichimae 7-18, Chuo Ward, Osaka, Osaka Prefecture, Japan",
                   "lat": 34.6687, "lng": 135.5023, "countryCode": "JP"},
                  {"osmId": "way/42", "name": "Osaka", "category": "역", "address": "Osaka, Japan",
                   "lat": 34.7025, "lng": 135.4959, "countryCode": "JP"},
                  {"osmId": "relation/7", "name": "Midosuji 1", "category": null, "address": "Midosuji 1, Japan",
                   "lat": 34.6, "lng": 135.5, "countryCode": "JP"}
                ]}
                """);
    }

    @Test
    @DisplayName("검색 입력 규칙: 빈 검색어, 101자, 좌표 하나만, 범위 밖 좌표, zoom만, zoom 0과 19는 400이고 Photon을 부르지 않는다")
    void searchValidation() {
        String token = editToken();
        assertValidationError(search(token).param("query", "   ").exchange());
        assertValidationError(search(token).param("query", "a".repeat(101)).exchange());
        assertValidationError(search(token).exchange());
        assertValidationError(search(token).param("query", "ramen").param("lat", "34").exchange());
        assertValidationError(search(token).param("query", "ramen").param("lng", "135").exchange());
        assertValidationError(search(token).param("query", "ramen").param("lat", "91").param("lng", "135").exchange());
        assertValidationError(search(token).param("query", "ramen").param("lat", "34").param("lng", "NaN").exchange());
        assertValidationError(search(token).param("query", "ramen").param("zoom", "10").exchange());
        assertValidationError(search(token).param("query", "ramen").param("lat", "34").param("lng", "135")
                .param("zoom", "0").exchange());
        assertValidationError(search(token).param("query", "ramen").param("lat", "34").param("lng", "135")
                .param("zoom", "19").exchange());
        assertThat(photon.requests()).isEmpty();
    }

    // --- 주소 ---

    @Test
    @DisplayName("주소: lat·lon·lang=en·limit=1로 /reverse를 부르고 거리부터 나라까지 이은 주소를 돌려준다")
    void addressSendsReverse() {
        photon.reply(REVERSE, 200, """
                {"features": [{"geometry": {"type": "Point", "coordinates": [2.2945, 48.8584]},
                  "properties": {"osm_type": "W", "osm_id": 5013364, "name": "Eiffel Tower",
                    "housenumber": "5", "street": "Avenue Anatole France", "city": "Paris", "state": "Ile-de-France",
                    "country": "France", "countrycode": "FR"}}]}
                """);

        MvcTestResult result = address(editToken()).param("lat", "48.8584").param("lng", "2.2945").exchange();

        assertThat(result).hasStatusOk().bodyJson().isStrictlyEqualTo("""
                {"address": "Avenue Anatole France 5, Paris, Ile-de-France, France"}
                """);
        assertThat(photon.requests()).singleElement().satisfies(request -> {
            assertThat(request.path()).isEqualTo(REVERSE);
            assertThat(request.query()).isEqualTo(Map.of(
                    "lat", "48.8584", "lon", "2.2945", "lang", "en", "limit", "1"));
        });
    }

    @Test
    @DisplayName("주소: 결과가 없으면 null, 주소 필드가 없으면 이름이다")
    void addressFallbacks() {
        photon.reply(REVERSE, 200, emptyBody());
        assertThat(address(editToken()).param("lat", "0").param("lng", "-140").exchange()).hasStatusOk()
                .bodyJson().isStrictlyEqualTo("{\"address\": null}");

        photon.reply(REVERSE, 200, """
                {"features": [{"geometry": {"type": "Point", "coordinates": [1, 2]},
                  "properties": {"osm_type": "N", "osm_id": 1, "name": "Lonely Rock"}}]}
                """);
        assertThat(address(editToken()).param("lat", "2").param("lng", "1").exchange()).hasStatusOk()
                .bodyJson().isStrictlyEqualTo("{\"address\": \"Lonely Rock\"}");
    }

    @Test
    @DisplayName("주소 입력 규칙: 범위 밖, 숫자가 아님, 빠진 값은 400이고 Photon을 부르지 않는다")
    void addressValidation() {
        String token = editToken();
        assertValidationError(address(token).param("lat", "91").param("lng", "0").exchange());
        assertValidationError(address(token).param("lat", "0").param("lng", "181").exchange());
        assertValidationError(address(token).param("lat", "abc").param("lng", "0").exchange());
        assertValidationError(address(token).param("lat", "0").exchange());
        assertThat(photon.requests()).isEmpty();
    }

    // --- 권한 ---

    @Test
    @DisplayName("토큰이 없거나 틀리면 401이고 Photon을 부르지 않는다. 보기 권한은 부를 수 있다")
    void participantTokenOnly() {
        assertUnauthorized(mvc.get().uri("/api/places/world/search").param("query", "ramen").exchange());
        assertUnauthorized(address("not-a-token").param("lat", "1").param("lng", "2").exchange());
        assertThat(photon.requests()).isEmpty();

        photon.reply(SEARCH, 200, emptyBody());
        assertThat(search(trips.token(InviteRole.VIEW)).param("query", "ramen").exchange()).hasStatusOk();
    }

    // --- Photon 실패 ---

    @Test
    @DisplayName("Photon이 500이나 429면 502 WORLD_SEARCH_UNAVAILABLE이고, 오류 응답과 로그에 본문과 검색어가 없다")
    void photonServerError(CapturedOutput output) {
        photon.reply(SEARCH, 500, "{\"message\": \"" + BODY_MARKER + "\"}");
        assertUnavailable(search(editToken()).param("query", "secret-query-word").exchange());

        photon.reply(SEARCH, 429, "{\"message\": \"" + BODY_MARKER + "\"}");
        assertUnavailable(search(editToken()).param("query", "secret-query-word").exchange());

        assertThat(output.getAll()).contains("Photon search 실패: 상태 500", "Photon search 실패: 상태 429")
                .doesNotContain(BODY_MARKER)
                .doesNotContain("secret-query-word");
    }

    @Test
    @DisplayName("Photon이 약속과 다른 모양으로 답하면 502 WORLD_SEARCH_UNAVAILABLE이다")
    void photonMalformedResponse() {
        photon.reply(SEARCH, 200, "<html>" + BODY_MARKER + "</html>");
        assertUnavailable(search(editToken()).param("query", "ramen").exchange());

        photon.reply(SEARCH, 200, "{\"type\": \"FeatureCollection\"}");
        assertUnavailable(search(editToken()).param("query", "ramen").exchange());
    }

    @Test
    @DisplayName("Photon이 3초 안에 답하지 않으면 502 WORLD_SEARCH_UNAVAILABLE이다")
    void photonTimeout() {
        photon.hang(SEARCH);

        long started = System.nanoTime();
        MvcTestResult result = search(editToken()).param("query", "ramen").exchange();
        Duration elapsed = Duration.ofNanos(System.nanoTime() - started);

        assertUnavailable(result);
        assertThat(elapsed).isBetween(Duration.ofMillis(2900), Duration.ofSeconds(8));
    }

    // --- 도우미 ---

    private String editToken() {
        return trips.token(InviteRole.EDIT);
    }

    private MockMvcRequestBuilder search(String token) {
        return mvc.get().uri("/api/places/world/search").header("Authorization", "Bearer " + token);
    }

    private MockMvcRequestBuilder address(String token) {
        return mvc.get().uri("/api/places/world/address").header("Authorization", "Bearer " + token);
    }

    private static String emptyBody() {
        return "{\"type\": \"FeatureCollection\", \"features\": []}";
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

    private static void assertUnavailable(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.BAD_GATEWAY)
                .hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .bodyJson().extractingPath("$.code").isEqualTo("WORLD_SEARCH_UNAVAILABLE");
        assertThat(TestSupport.body(result)).doesNotContain(BODY_MARKER);
    }
}
