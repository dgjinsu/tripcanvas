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

/** 해외 숙소의 가까운 역(결정 0106). Photon의 {@code /reverse}는 가짜 서버가 흉내 낸다. */
@ApiIntegrationTest
@ExtendWith(OutputCaptureExtension.class)
class WorldStationApiTest {

    private static final String REVERSE = WorldStationClient.REVERSE_PATH;
    private static final String URI = "/api/places/world/nearest-station";
    private static final String NONE = "{\"type\": \"FeatureCollection\", \"features\": []}";

    /** Photon 응답에만 있는 글. 오류 응답과 로그에 새면 안 된다. */
    private static final String BODY_MARKER = "photon-station-body-must-not-leak";

    @Autowired
    MockMvcTester mvc;

    @Autowired
    FakeKakaoLocalServer photon;

    @Autowired
    WorldStationClient client;

    @Autowired
    TestTrips trips;

    @BeforeEach
    @AfterEach
    void reset() {
        photon.reset();
        client.forgetCached();
    }

    @Test
    @DisplayName("반올림한 좌표, 반경 5km, 5개, 영어 이름, 철도역 태그 둘을 보내고 키 없이 우리 이름의 User-Agent를 싣는다")
    void sendsPhotonRequest() {
        photon.reply(REVERSE, 200, NONE);

        assertThat(nearest(editToken()).param("lat", "35.693812").param("lng", "139.703418").exchange())
                .hasStatusOk();

        assertThat(photon.requests()).singleElement().satisfies(request -> {
            assertThat(request.method()).isEqualTo("GET");
            assertThat(request.path()).isEqualTo(REVERSE);
            assertThat(request.authorization()).isNull();
            assertThat(request.userAgent()).isEqualTo(PhotonClient.USER_AGENT);
            assertThat(request.query()).containsAllEntriesOf(Map.of(
                    "lat", "35.6938",
                    "lon", "139.7034",
                    "radius", "5",
                    "limit", "5",
                    "lang", "en"));
            assertThat(request.rawQuery()).contains("osm_tag=railway:station", "osm_tag=railway:halt");
        });
    }

    @Test
    @DisplayName("철도역 가운데 직선 거리가 가장 짧은 곳을 고른다. 다른 태그, 이름 없음, 반경 밖, 좌표 없음은 뺀다")
    void picksNearestStation() {
        photon.reply(REVERSE, 200, """
                {"type": "FeatureCollection", "features": [
                  {"type": "Feature", "geometry": {"type": "Point", "coordinates": [139.7058, 35.6909]},
                   "properties": {"osm_type": "N", "osm_id": 1, "osm_key": "railway", "osm_value": "station",
                     "name": "Shinjuku-sanchome", "countrycode": "JP"}},
                  {"type": "Feature", "geometry": {"type": "Point", "coordinates": [139.7030, 35.6925]},
                   "properties": {"osm_type": "N", "osm_id": 2, "osm_key": "public_transport", "osm_value": "station",
                     "name": "Busta Shinjuku"}},
                  {"type": "Feature", "geometry": {"type": "Point", "coordinates": [139.7035, 35.6937]},
                   "properties": {"osm_type": "N", "osm_id": 3, "osm_key": "railway", "osm_value": "station",
                     "name": " "}},
                  {"type": "Feature", "geometry": {"type": "Point", "coordinates": [139.75, 35.75]},
                   "properties": {"osm_type": "N", "osm_id": 4, "osm_key": "railway", "osm_value": "station",
                     "name": "Far Away"}},
                  {"type": "Feature", "geometry": null,
                   "properties": {"osm_type": "N", "osm_id": 5, "osm_key": "railway", "osm_value": "station",
                     "name": "No Point"}},
                  {"type": "Feature", "geometry": {"type": "Point", "coordinates": [139.7000, 35.6955]},
                   "properties": {"osm_type": "N", "osm_id": 6, "osm_key": "railway", "osm_value": "station",
                     "name": " Seibu-Shinjuku "}},
                  null
                ]}
                """);

        MvcTestResult result = nearest(trips.token(InviteRole.VIEW)).param("lat", "35.69381")
                .param("lng", "139.70342").exchange();

        assertThat(result).hasStatusOk().bodyJson().isStrictlyEqualTo("""
                {"name": "Seibu-Shinjuku", "distance": 362, "walkMinutes": 8}
                """);
    }

    @Test
    @DisplayName("작은 역(railway=halt)도 역이다")
    void haltIsStation() {
        photon.reply(REVERSE, 200, """
                {"features": [
                  {"geometry": {"type": "Point", "coordinates": [139.71, 35.70]},
                   "properties": {"osm_key": "railway", "osm_value": "halt", "name": "Small Halt"}}
                ]}
                """);

        assertThat(nearest(editToken()).param("lat", "35.69381").param("lng", "139.70342").exchange())
                .hasStatusOk().bodyJson().isStrictlyEqualTo("""
                        {"name": "Small Halt", "distance": 909, "walkMinutes": 18}
                        """);
    }

    @Test
    @DisplayName("반경 안에 역이 없으면 셋 다 null이다")
    void noStation() {
        photon.reply(REVERSE, 200, NONE);

        assertThat(nearest(editToken()).param("lat", "19.64").param("lng", "-155.9969").exchange())
                .hasStatusOk().bodyJson().isStrictlyEqualTo("""
                        {"name": null, "distance": null, "walkMinutes": null}
                        """);
    }

    @Test
    @DisplayName("같은 자리는 기억한 역으로 답하고 Photon을 다시 부르지 않는다. 거리는 요청 좌표로 다시 셈한다")
    void cachesSamePlace() {
        photon.reply(REVERSE, 200, """
                {"features": [
                  {"geometry": {"type": "Point", "coordinates": [139.7058, 35.6909]},
                   "properties": {"osm_key": "railway", "osm_value": "station", "name": "Shinjuku-sanchome"}}
                ]}
                """);

        MvcTestResult first = nearest(editToken()).param("lat", "35.69381").param("lng", "139.70342").exchange();
        MvcTestResult second = nearest(editToken()).param("lat", "35.69378").param("lng", "139.70344").exchange();

        assertThat(first).hasStatusOk().bodyJson().isStrictlyEqualTo("""
                {"name": "Shinjuku-sanchome", "distance": 388, "walkMinutes": 8}
                """);
        assertThat(second).hasStatusOk().bodyJson().isStrictlyEqualTo("""
                {"name": "Shinjuku-sanchome", "distance": 385, "walkMinutes": 8}
                """);
        assertThat(photon.requests()).hasSize(1);
    }

    @Test
    @DisplayName("역이 없다는 것도 기억한다")
    void cachesNoStation() {
        photon.reply(REVERSE, 200, NONE);

        assertThat(nearest(editToken()).param("lat", "19.64").param("lng", "-155.9969").exchange()).hasStatusOk();
        assertThat(nearest(editToken()).param("lat", "19.64").param("lng", "-155.9969").exchange()).hasStatusOk();

        assertThat(photon.requests()).hasSize(1);
    }

    @Test
    @DisplayName("입력 규칙: 범위 밖, 숫자가 아님, 하나만 보내면 400이고 Photon을 부르지 않는다")
    void validation() {
        String token = editToken();
        assertValidation(nearest(token).param("lat", "91").param("lng", "2").exchange());
        assertValidation(nearest(token).param("lat", "48").param("lng", "-181").exchange());
        assertValidation(nearest(token).param("lat", "NaN").param("lng", "2").exchange());
        assertValidation(nearest(token).param("lat", "48").exchange());
        assertThat(photon.requests()).isEmpty();
    }

    @Test
    @DisplayName("토큰이 없거나 틀리면 401이고 Photon을 부르지 않는다")
    void participantTokenOnly() {
        assertThat(mvc.get().uri(URI).param("lat", "48.8584").param("lng", "2.2945").exchange())
                .hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(nearest("not-a-token").param("lat", "48.8584").param("lng", "2.2945").exchange())
                .hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(photon.requests()).isEmpty();
    }

    @Test
    @DisplayName("Photon이 500이나 403이면 502 WORLD_SEARCH_UNAVAILABLE이고, 오류 응답과 로그에 본문과 좌표가 없다")
    void serverError(CapturedOutput output) {
        photon.reply(REVERSE, 500, "{\"message\": \"" + BODY_MARKER + "\"}");
        assertUnavailable(nearest(editToken()).param("lat", "48.858412").param("lng", "2.294517").exchange());

        photon.reply(REVERSE, 403, "<html>" + BODY_MARKER + "</html>");
        assertUnavailable(nearest(editToken()).param("lat", "48.858412").param("lng", "2.294517").exchange());

        assertThat(output.getAll())
                .contains("Photon nearest-station 실패: 상태 500", "Photon nearest-station 실패: 상태 403")
                .doesNotContain(BODY_MARKER)
                .doesNotContain("48.858")
                .doesNotContain("2.2945");
    }

    @Test
    @DisplayName("Photon이 features 없는 모양으로 답하면 502이고 기억하지 않는다")
    void malformedResponse() {
        photon.reply(REVERSE, 200, "{\"type\": \"" + BODY_MARKER + "\"}");
        assertUnavailable(nearest(editToken()).param("lat", "48.8584").param("lng", "2.2945").exchange());

        photon.reply(REVERSE, 200, "<html>" + BODY_MARKER + "</html>");
        assertUnavailable(nearest(editToken()).param("lat", "48.8584").param("lng", "2.2945").exchange());

        photon.reply(REVERSE, 200, NONE);
        assertThat(nearest(editToken()).param("lat", "48.8584").param("lng", "2.2945").exchange()).hasStatusOk();
        assertThat(photon.requests()).hasSize(3);
    }

    @Test
    @DisplayName("호출 제한은 world-station 묶음이다. 기억한 답도 센다")
    void rateLimitedOnItsOwn() {
        photon.reply(REVERSE, 200, NONE);
        String token = editToken();

        MvcTestResult blocked = null;
        for (int i = 0; i < 200 && blocked == null; i++) {
            MvcTestResult result = nearest(token).param("lat", "48.8584").param("lng", "2.2945").exchange();
            if (result.getResponse().getStatus() == HttpStatus.TOO_MANY_REQUESTS.value()) {
                blocked = result;
            }
        }

        assertThat(blocked).isNotNull();
        assertThat(blocked).bodyJson().extractingPath("$.code").isEqualTo("TOO_MANY_REQUESTS");
        assertThat(photon.requests()).hasSize(1);
        // 해외 장소 검색(world-places)은 따로 센다.
        photon.reply(PhotonClient.SEARCH_PATH, 200, NONE);
        assertThat(mvc.get().uri("/api/places/world/search").param("query", "Paris")
                .header("Authorization", "Bearer " + token).exchange()).hasStatusOk();
    }

    // --- 도우미 ---

    private String editToken() {
        return trips.token(InviteRole.EDIT);
    }

    private MockMvcRequestBuilder nearest(String token) {
        return mvc.get().uri(URI).header("Authorization", "Bearer " + token);
    }

    private static void assertValidation(MvcTestResult result) {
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
