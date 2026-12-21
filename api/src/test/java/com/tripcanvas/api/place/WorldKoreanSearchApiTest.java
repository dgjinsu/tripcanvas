package com.tripcanvas.api.place;

import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.FakeKakaoLocalServer;
import com.tripcanvas.api.TestSupport;
import com.tripcanvas.api.TestTrips;
import com.tripcanvas.api.invite.InviteRole;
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

/** 한국어로 찾는 해외 장소 검색(결정 0096). Nominatim은 가짜 서버가 흉내 낸다. */
@ApiIntegrationTest
@ExtendWith(OutputCaptureExtension.class)
class WorldKoreanSearchApiTest {

    private static final String SEARCH = NominatimClient.SEARCH_PATH;
    private static final String URI = "/api/places/world/korean-search";

    /** Nominatim 응답에만 있는 글. 오류 응답과 로그에 새면 안 된다. */
    private static final String BODY_MARKER = "nominatim-body-must-not-leak";

    @Autowired
    MockMvcTester mvc;

    @Autowired
    FakeKakaoLocalServer nominatim;

    @Autowired
    NominatimClient client;

    @Autowired
    TestTrips trips;

    @BeforeEach
    @AfterEach
    void reset() {
        nominatim.reset();
        client.forgetCached();
    }

    @Test
    @DisplayName("q·format=jsonv2·limit=15·accept-language=ko·addressdetails=1을 보내고 키 없이 우리 이름의 User-Agent를 싣는다")
    void sendsNominatimRequest() {
        nominatim.reply(SEARCH, 200, "[]");

        assertThat(search(editToken()).param("query", "  도쿄   타워 & 551+Horai=1 ").exchange()).hasStatusOk()
                .bodyJson().isStrictlyEqualTo("{\"places\": []}");

        assertThat(nominatim.requests()).singleElement().satisfies(request -> {
            assertThat(request.method()).isEqualTo("GET");
            assertThat(request.path()).isEqualTo(SEARCH);
            assertThat(request.authorization()).isNull();
            assertThat(request.userAgent()).isEqualTo(PhotonClient.USER_AGENT);
            assertThat(request.query()).isEqualTo(Map.of(
                    "q", "도쿄 타워 & 551+Horai=1",
                    "format", "jsonv2",
                    "limit", "15",
                    "accept-language", "ko",
                    "addressdetails", "1"));
        });
    }

    @Test
    @DisplayName("가까운 자리가 있으면 그 둘레를 viewbox로 보낸다. zoom이 없으면 10이다")
    void sendsViewboxNear() {
        nominatim.reply(SEARCH, 200, "[]");

        assertThat(search(editToken()).param("query", "라멘").param("lat", "34.6937").param("lng", "135.5")
                .exchange()).hasStatusOk();
        assertThat(search(editToken()).param("query", "라멘").param("lat", "34.6937").param("lng", "135.5")
                .param("zoom", "14").exchange()).hasStatusOk();

        assertThat(nominatim.requests()).extracting(request -> request.query().get("viewbox"))
                .containsExactly("135.3242,34.5179,135.6758,34.8695", "135.489,34.6827,135.511,34.7047");
    }

    @Test
    @DisplayName("OSM id, 한국어 이름, 한국어 종류, 주소, 좌표, 나라를 옮긴다. id·좌표·이름이 없는 결과는 뺀다")
    void mapsFields() {
        nominatim.reply(SEARCH, 200, """
                [
                  {"place_id": 1, "licence": "Data © OpenStreetMap contributors", "osm_type": "relation",
                   "osm_id": 4247312, "lat": "35.6585848", "lon": "139.7454290", "category": "tourism",
                   "type": "attraction", "name": "도쿄 타워", "display_name": "도쿄 타워, 시바코엔, 미나토구, 도쿄도, 일본",
                   "address": {"tourism": "도쿄 타워", "quarter": "시바코엔4초메", "suburb": "시바코엔",
                     "city": "미나토구", "state": "도쿄도", "postcode": "105-0011", "country": "일본",
                     "country_code": "jp"}},
                  {"osm_type": "way", "osm_id": "1164860428", "lat": 33.5935, "lon": 130.4052,
                   "category": "amenity", "type": "restaurant", "name": "이치란 라멘",
                   "address": {"road": "中洲", "house_number": "5-3-2", "city_district": "하카타구",
                     "town": "후쿠오카", "province": "후쿠오카현", "country": "일본", "country_code": "jp"}},
                  {"osm_type": "node", "osm_id": 7, "lat": "48.8584", "lon": "2.2945", "category": "made_up",
                   "type": "thing", "name": "", "address": {"road": "Avenue Anatole France", "house_number": "5",
                     "city": "파리", "city_district": "파리", "country": "프랑스", "country_code": "fr"}},
                  {"osm_type": "node", "lat": "1", "lon": "2", "name": "id 없음"},
                  {"osm_type": "postcode", "osm_id": 9, "lat": "1", "lon": "2", "name": "우편번호"},
                  {"osm_type": "node", "osm_id": 10, "lat": "abc", "lon": "2", "name": "좌표 글"},
                  {"osm_type": "node", "osm_id": 11, "lat": "91", "lon": "2", "name": "위도 밖"},
                  {"osm_type": "node", "osm_id": 12, "lat": "1", "lon": "2", "name": " "},
                  null
                ]
                """);

        MvcTestResult result = search(editToken()).param("query", "도쿄 타워").exchange();

        assertThat(result).hasStatusOk().bodyJson().isStrictlyEqualTo("""
                {"places": [
                  {"osmId": "relation/4247312", "name": "도쿄 타워", "category": "관광지",
                   "address": "시바코엔, 미나토구, 도쿄도, 일본",
                   "lat": 35.6585848, "lng": 139.745429, "countryCode": "JP"},
                  {"osmId": "way/1164860428", "name": "이치란 라멘", "category": "음식점",
                   "address": "中洲 5-3-2, 하카타구, 후쿠오카, 후쿠오카현, 일본",
                   "lat": 33.5935, "lng": 130.4052, "countryCode": "JP"},
                  {"osmId": "node/7", "name": "Avenue Anatole France 5", "category": null,
                   "address": "Avenue Anatole France 5, 파리, 프랑스",
                   "lat": 48.8584, "lng": 2.2945, "countryCode": "FR"}
                ]}
                """);
    }

    @Test
    @DisplayName("같은 검색은 기억한 결과로 답하고 Nominatim을 다시 부르지 않는다")
    void cachesSameQuery() {
        nominatim.reply(SEARCH, 200, """
                [{"osm_type": "way", "osm_id": 5013364, "lat": "48.8582602", "lon": "2.2944991",
                  "category": "man_made", "type": "tower", "name": "에펠탑",
                  "address": {"city": "파리", "country": "프랑스", "country_code": "fr"}}]
                """);

        MvcTestResult first = search(editToken()).param("query", "에펠탑").exchange();
        MvcTestResult second = search(trips.token(InviteRole.VIEW)).param("query", " 에펠탑 ").exchange();

        assertThat(first).hasStatusOk();
        assertThat(TestSupport.body(second)).isEqualTo(TestSupport.body(first)).contains("에펠탑");
        assertThat(nominatim.requests()).hasSize(1);
    }

    @Test
    @DisplayName("입력 규칙: 한글이 없는 검색어, 빈 검색어, 101자, 좌표 하나만, zoom만은 400이고 Nominatim을 부르지 않는다")
    void validation() {
        String token = editToken();
        assertValidationError(search(token).param("query", "Tokyo Tower").exchange());
        assertValidationError(search(token).param("query", "東京タワー").exchange());
        assertValidationError(search(token).param("query", "   ").exchange());
        assertValidationError(search(token).param("query", "가".repeat(101)).exchange());
        assertValidationError(search(token).exchange());
        assertValidationError(search(token).param("query", "라멘").param("lat", "34").exchange());
        assertValidationError(search(token).param("query", "라멘").param("zoom", "10").exchange());
        assertValidationError(search(token).param("query", "라멘").param("lat", "34").param("lng", "135")
                .param("zoom", "19").exchange());
        assertThat(nominatim.requests()).isEmpty();
    }

    @Test
    @DisplayName("한글 자모만 있어도, 다른 글자와 섞여도 받는다")
    void acceptsMixedHangul() {
        nominatim.reply(SEARCH, 200, "[]");
        assertThat(search(editToken()).param("query", "Ichiran 라멘").exchange()).hasStatusOk();
        assertThat(search(editToken()).param("query", "ㄹㅁ").exchange()).hasStatusOk();
        assertThat(nominatim.requests()).hasSize(2);
    }

    @Test
    @DisplayName("토큰이 없거나 틀리면 401이고 Nominatim을 부르지 않는다")
    void participantTokenOnly() {
        assertThat(mvc.get().uri(URI).param("query", "도쿄 타워").exchange()).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(search("not-a-token").param("query", "도쿄 타워").exchange()).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(nominatim.requests()).isEmpty();
    }

    @Test
    @DisplayName("Nominatim이 500이나 403이면 502 WORLD_SEARCH_UNAVAILABLE이고, 오류 응답과 로그에 본문과 검색어가 없다")
    void serverError(CapturedOutput output) {
        nominatim.reply(SEARCH, 500, "{\"error\": \"" + BODY_MARKER + "\"}");
        assertUnavailable(search(editToken()).param("query", "비밀검색어").exchange());

        nominatim.reply(SEARCH, 403, "<html>" + BODY_MARKER + "</html>");
        assertUnavailable(search(editToken()).param("query", "비밀검색어").exchange());

        assertThat(output.getAll()).contains("Nominatim search 실패: 상태 500", "Nominatim search 실패: 상태 403")
                .doesNotContain(BODY_MARKER)
                .doesNotContain("비밀검색어");
    }

    @Test
    @DisplayName("Nominatim이 배열이 아닌 모양으로 답하면 502 WORLD_SEARCH_UNAVAILABLE이고 기억하지 않는다")
    void malformedResponse() {
        nominatim.reply(SEARCH, 200, "{\"error\": \"" + BODY_MARKER + "\"}");
        assertUnavailable(search(editToken()).param("query", "도쿄 타워").exchange());

        nominatim.reply(SEARCH, 200, "<html>" + BODY_MARKER + "</html>");
        assertUnavailable(search(editToken()).param("query", "도쿄 타워").exchange());

        nominatim.reply(SEARCH, 200, "[]");
        assertThat(search(editToken()).param("query", "도쿄 타워").exchange()).hasStatusOk();
        assertThat(nominatim.requests()).hasSize(3);
    }

    // --- 도우미 ---

    private String editToken() {
        return trips.token(InviteRole.EDIT);
    }

    private MockMvcRequestBuilder search(String token) {
        return mvc.get().uri(URI).header("Authorization", "Bearer " + token);
    }

    private static void assertValidationError(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.BAD_REQUEST)
                .hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .bodyJson().extractingPath("$.code").isEqualTo("VALIDATION");
    }

    private static void assertUnavailable(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.BAD_GATEWAY)
                .hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .bodyJson().extractingPath("$.code").isEqualTo("WORLD_SEARCH_UNAVAILABLE");
        assertThat(TestSupport.body(result)).doesNotContain(BODY_MARKER);
    }
}
