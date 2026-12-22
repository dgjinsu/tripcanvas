package com.tripcanvas.api.place;

import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.FakeKakaoLocalServer;
import com.tripcanvas.api.TestSupport;
import com.tripcanvas.api.TestTrips;
import com.tripcanvas.api.invite.InviteRole;
import java.util.Map;
import java.util.stream.IntStream;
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

/** 해외 장소의 영업시간·전화·웹사이트(결정 0105). Nominatim은 가짜 서버가 흉내 낸다. */
@ApiIntegrationTest
@ExtendWith(OutputCaptureExtension.class)
class WorldPlaceDetailsApiTest {

    private static final String LOOKUP = NominatimClient.LOOKUP_PATH;
    private static final String URI = "/api/places/world/details";

    /** Nominatim 응답에만 있는 글. 오류 응답과 로그에 새면 안 된다. */
    private static final String BODY_MARKER = "lookup-body-must-not-leak";

    @Autowired
    MockMvcTester mvc;

    @Autowired
    FakeKakaoLocalServer nominatim;

    @Autowired
    OsmPlaceDetails details;

    @Autowired
    TestTrips trips;

    @BeforeEach
    @AfterEach
    void reset() {
        nominatim.reset();
        details.forgetCached();
    }

    @Test
    @DisplayName("osm_ids를 N·W·R 꼴로 묶어 /lookup을 한 번 부르고, 키 없이 우리 이름의 User-Agent를 싣는다")
    void sendsLookupRequest() {
        nominatim.reply(LOOKUP, 200, "[]");

        assertThat(lookup(editToken()).param("osm", "node/1", "way/22", "relation/333").exchange()).hasStatusOk();

        assertThat(nominatim.requests()).singleElement().satisfies(request -> {
            assertThat(request.method()).isEqualTo("GET");
            assertThat(request.path()).isEqualTo(LOOKUP);
            assertThat(request.authorization()).isNull();
            assertThat(request.userAgent()).isEqualTo(PhotonClient.USER_AGENT);
            assertThat(request.query()).isEqualTo(Map.of(
                    "osm_ids", "N1,W22,R333",
                    "format", "jsonv2",
                    "extratags", "1",
                    "addressdetails", "0"));
        });
    }

    @Test
    @DisplayName("영업시간, 전화, 웹사이트를 옮긴다. 요청 차례대로, 없는 장소와 없는 태그는 null로 준다")
    void mapsTags() {
        nominatim.reply(LOOKUP, 200, """
                [
                  {"place_id": 1, "osm_type": "way", "osm_id": 5013364, "name": "Tour Eiffel",
                   "extratags": {"opening_hours": " 09:30-23:45; Jul 14 off ", "website": "https://www.toureiffel.paris/",
                     "fee": "10-25€"}},
                  {"osm_type": "relation", "osm_id": "4247312",
                   "extratags": {"opening_hours": "Mo-Su 09:00-23:00", "contact:phone": "+81 3-3433-5111",
                     "contact:website": "www.tokyotower.co.jp", "height": 21}},
                  {"osm_type": "node", "osm_id": 7, "extratags": null},
                  {"osm_type": "node", "osm_id": 999, "extratags": {"opening_hours": "24/7"}},
                  null
                ]
                """);

        MvcTestResult result = lookup(editToken())
                .param("osm", "relation/4247312", "node/8", "way/5013364", "node/7").exchange();

        assertThat(result).hasStatusOk().bodyJson().isStrictlyEqualTo("""
                {"places": [
                  {"osmId": "relation/4247312", "openingHours": "Mo-Su 09:00-23:00", "phone": "+81 3-3433-5111",
                   "website": "https://www.tokyotower.co.jp"},
                  {"osmId": "node/8", "openingHours": null, "phone": null, "website": null},
                  {"osmId": "way/5013364", "openingHours": "09:30-23:45; Jul 14 off", "phone": null,
                   "website": "https://www.toureiffel.paris/"},
                  {"osmId": "node/7", "openingHours": null, "phone": null, "website": null}
                ]}
                """);
    }

    @Test
    @DisplayName("받은 장소는 없는 장소까지 기억한다. 다시 물으면 기억하지 않은 id만 묶어 부른다")
    void cachesById() {
        nominatim.reply(LOOKUP, 200, """
                [{"osm_type": "node", "osm_id": 1, "extratags": {"opening_hours": "Mo-Fr 10:00-18:00"}}]
                """);

        MvcTestResult first = lookup(editToken()).param("osm", "node/1", "node/2").exchange();
        MvcTestResult again = lookup(trips.token(InviteRole.VIEW)).param("osm", "node/2", "node/1").exchange();
        MvcTestResult more = lookup(editToken()).param("osm", "node/1", "node/3").exchange();

        assertThat(first).hasStatusOk();
        assertThat(again).hasStatusOk().bodyJson().extractingPath("$.places[1].openingHours")
                .isEqualTo("Mo-Fr 10:00-18:00");
        assertThat(more).hasStatusOk();
        assertThat(nominatim.requests()).extracting(request -> request.query().get("osm_ids"))
                .containsExactly("N1,N2", "N3");
    }

    @Test
    @DisplayName("같은 id를 여러 번 보내면 한 번만 묻고 한 번만 답한다. 앞뒤 공백은 지운다")
    void deduplicates() {
        nominatim.reply(LOOKUP, 200, "[]");

        assertThat(lookup(editToken()).param("osm", "node/1", "way/2", " node/1 ").exchange()).hasStatusOk()
                .bodyJson().extractingPath("$.places.length()").isEqualTo(2);

        assertThat(nominatim.requests()).singleElement()
                .satisfies(request -> assertThat(request.query().get("osm_ids")).isEqualTo("N1,W2"));
    }

    @Test
    @DisplayName("입력 규칙: 꼴이 틀린 id, 0번, 없는 값, 51개는 400이고 Nominatim을 부르지 않는다")
    void validation() {
        String token = editToken();
        assertValidationError(lookup(token).exchange());
        assertValidationError(lookup(token).param("osm", "").exchange());
        assertValidationError(lookup(token).param("osm", "node/0").exchange());
        assertValidationError(lookup(token).param("osm", "node/abc").exchange());
        assertValidationError(lookup(token).param("osm", "area/1").exchange());
        assertValidationError(lookup(token).param("osm", "N123").exchange());
        assertValidationError(lookup(token).param("osm", "node/1&format=xml").exchange());
        assertValidationError(lookup(token)
                .param("osm", IntStream.rangeClosed(1, 51).mapToObj(i -> "node/" + i).toArray(String[]::new))
                .exchange());

        assertThat(nominatim.requests()).isEmpty();
    }

    @Test
    @DisplayName("50개는 받는다")
    void acceptsFifty() {
        nominatim.reply(LOOKUP, 200, "[]");

        assertThat(lookup(editToken())
                .param("osm", IntStream.rangeClosed(1, 50).mapToObj(i -> "node/" + i).toArray(String[]::new))
                .exchange()).hasStatusOk().bodyJson().extractingPath("$.places.length()").isEqualTo(50);
    }

    @Test
    @DisplayName("토큰이 없거나 틀리면 401이고 Nominatim을 부르지 않는다")
    void participantTokenOnly() {
        assertThat(mvc.get().uri(URI).param("osm", "node/1").exchange()).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(lookup("not-a-token").param("osm", "node/1").exchange()).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(nominatim.requests()).isEmpty();
    }

    @Test
    @DisplayName("Nominatim이 500이거나 배열이 아니면 502 PLACE_DETAILS_UNAVAILABLE이고, 본문을 내보내지 않고 기억하지 않는다")
    void failure(CapturedOutput output) {
        nominatim.reply(LOOKUP, 500, "{\"error\": \"" + BODY_MARKER + "\"}");
        assertUnavailable(lookup(editToken()).param("osm", "node/1").exchange());
        nominatim.reply(LOOKUP, 200, "{\"error\": \"" + BODY_MARKER + "\"}");
        assertUnavailable(lookup(editToken()).param("osm", "node/1").exchange());

        nominatim.reply(LOOKUP, 200, "[]");
        assertThat(lookup(editToken()).param("osm", "node/1").exchange()).hasStatusOk();

        assertThat(nominatim.requests()).hasSize(3);
        assertThat(output.getAll()).contains("Nominatim lookup 실패: 상태 500").doesNotContain(BODY_MARKER);
    }

    // --- 도우미 ---

    private String editToken() {
        return trips.token(InviteRole.EDIT);
    }

    private MockMvcRequestBuilder lookup(String token) {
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
                .bodyJson().extractingPath("$.code").isEqualTo("PLACE_DETAILS_UNAVAILABLE");
        assertThat(TestSupport.body(result)).doesNotContain(BODY_MARKER);
    }
}
