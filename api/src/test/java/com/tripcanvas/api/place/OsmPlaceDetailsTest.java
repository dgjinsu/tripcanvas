package com.tripcanvas.api.place;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.tripcanvas.api.FakeKakaoLocalServer;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.place.PlaceDtos.WorldPlaceDetails;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 스프링 없이 보는 해외 장소 영업시간 받기의 규칙(결정 0105). 가짜 Nominatim을 따로 띄운다. */
class OsmPlaceDetailsTest {

    private static final String LOOKUP = NominatimClient.LOOKUP_PATH;
    private static final String SEARCH = NominatimClient.SEARCH_PATH;
    private static FakeKakaoLocalServer server;

    @BeforeAll
    static void start() {
        server = FakeKakaoLocalServer.start();
    }

    @AfterAll
    static void stop() {
        server.close();
    }

    @BeforeEach
    void reset() {
        server.reset();
        server.reply(LOOKUP, 200, """
                [{"osm_type": "node", "osm_id": 1, "extratags": {"opening_hours": "24/7"}}]
                """);
        server.reply(SEARCH, 200, "[]");
    }

    @Test
    @DisplayName("Nominatim 주소가 비어 있으면 부르지 않고 502 PLACE_DETAILS_UNAVAILABLE이다")
    void disabledWhenBaseUrlBlank() {
        OsmPlaceDetails details = details(nominatim(" ", Duration.ZERO, Duration.ZERO), new AtomicLong());

        assertCode(() -> details.details(List.of("node/1")), ErrorCode.PLACE_DETAILS_UNAVAILABLE);
        assertThat(server.requests()).isEmpty();
    }

    @Test
    @DisplayName("한국어 검색과 차례를 나눠 쓴다. 검색 바로 뒤의 받기는 간격만큼 기다리고, 너무 밀리면 503 PLACE_DETAILS_BUSY다")
    void sharesSpacingWithSearch() {
        NominatimClient spaced = nominatim(server.baseUrl(), Duration.ofMillis(400), Duration.ofSeconds(2));
        OsmPlaceDetails details = details(spaced, new AtomicLong());

        long started = System.nanoTime();
        spaced.search("도쿄 타워", null);
        details.details(List.of("node/1"));
        assertThat(Duration.ofNanos(System.nanoTime() - started)).isGreaterThanOrEqualTo(Duration.ofMillis(390));

        NominatimClient busy = nominatim(server.baseUrl(), Duration.ofSeconds(10), Duration.ofSeconds(1));
        OsmPlaceDetails busyDetails = details(busy, new AtomicLong());
        busy.search("에펠탑", null);
        assertCode(() -> busyDetails.details(List.of("node/2")), ErrorCode.PLACE_DETAILS_BUSY);

        assertThat(server.requests()).extracting(FakeKakaoLocalServer.Request::path)
                .containsExactly(SEARCH, LOOKUP, SEARCH);
    }

    @Test
    @DisplayName("기억한 장소는 차례 없이 답한다. 기간이 지나면 다시 부른다")
    void cachesUntilTtl() {
        AtomicLong now = new AtomicLong();
        NominatimClient client = new NominatimClient(new NominatimProperties(server.baseUrl(), null,
                Duration.ofSeconds(2), Duration.ofSeconds(10), Duration.ZERO, 10, Duration.ofHours(1)), now::get);
        OsmPlaceDetails details = details(client, now);

        assertThat(details.details(List.of("node/1"))).singleElement()
                .extracting(WorldPlaceDetails::openingHours).isEqualTo("24/7");
        assertThat(details.details(List.of("node/1"))).singleElement()
                .extracting(WorldPlaceDetails::openingHours).isEqualTo("24/7");
        assertThat(server.requests()).hasSize(1);

        now.addAndGet(Duration.ofDays(1).toNanos());
        server.reset();
        server.reply(LOOKUP, 200, "[]");
        // 서버 전체 간격(10초)도 같은 시계로 센다. 하루가 지났으니 바로 부른다.
        assertThat(details.details(List.of("node/1"))).singleElement()
                .extracting(WorldPlaceDetails::openingHours).isNull();
        assertThat(server.requests()).hasSize(1);
    }

    @Test
    @DisplayName("실패는 기억하지 않는다. 운영자가 정한 연락 주소를 email로 보낸다")
    void failureNotCached() {
        server.reply(LOOKUP, 503, "{}");
        NominatimClient client = new NominatimClient(new NominatimProperties(server.baseUrl(), "ops@example.test",
                Duration.ofSeconds(2), Duration.ZERO, Duration.ZERO, 10, Duration.ofHours(1)));
        OsmPlaceDetails details = details(client, new AtomicLong());

        assertCode(() -> details.details(List.of("node/1")), ErrorCode.PLACE_DETAILS_UNAVAILABLE);
        server.reply(LOOKUP, 200, "[]");
        details.details(List.of("node/1"));

        assertThat(server.requests()).hasSize(2)
                .allSatisfy(request -> assertThat(request.query()).containsEntry("email", "ops@example.test"));
    }

    @Test
    @DisplayName("전화는 phone이 먼저이고 없으면 contact:phone이다. 255자를 넘거나 빈 값은 버린다")
    void picksTags() {
        assertThat(OsmPlaceDetails.fromTags("node/1", Map.of(
                "phone", " +33 1 23 ", "contact:phone", "+33 9", "opening_hours", "  ")))
                .isEqualTo(new WorldPlaceDetails("node/1", null, "+33 1 23", null));
        assertThat(OsmPlaceDetails.fromTags("node/1", Map.of(
                "contact:phone", "+33 9", "opening_hours", "x".repeat(256), "website", "ftp://a.example",
                "contact:website", "https://b.example/")))
                .isEqualTo(new WorldPlaceDetails("node/1", null, "+33 9", "https://b.example/"));
    }

    @Test
    @DisplayName("웹사이트는 http(s) 주소만 준다. 스킴이 없으면 https를 붙인다")
    void website() {
        assertThat(OsmPlaceDetails.website("https://www.toureiffel.paris/")).isEqualTo("https://www.toureiffel.paris/");
        assertThat(OsmPlaceDetails.website("HTTP://Example.com/a?b=1")).isEqualTo("HTTP://Example.com/a?b=1");
        assertThat(OsmPlaceDetails.website("www.tokyotower.co.jp")).isEqualTo("https://www.tokyotower.co.jp");
        assertThat(OsmPlaceDetails.website("example.com/menu")).isEqualTo("https://example.com/menu");
        assertThat(OsmPlaceDetails.website("javascript:alert(1)")).isNull();
        assertThat(OsmPlaceDetails.website("mailto:a@example.com")).isNull();
        assertThat(OsmPlaceDetails.website("https://user:pw@example.com")).isNull();
        assertThat(OsmPlaceDetails.website("https://localhost")).isNull();
        assertThat(OsmPlaceDetails.website("two sites.com")).isNull();
        assertThat(OsmPlaceDetails.website("not a url")).isNull();
        assertThat(OsmPlaceDetails.website(null)).isNull();
    }

    @Test
    @DisplayName("OSM id를 /lookup 꼴로 바꾼다. 틀린 꼴은 null이다")
    void shortOsmId() {
        assertThat(NominatimClient.shortOsmId("node/1")).isEqualTo("N1");
        assertThat(NominatimClient.shortOsmId("way/22")).isEqualTo("W22");
        assertThat(NominatimClient.shortOsmId("relation/333")).isEqualTo("R333");
        assertThat(NominatimClient.shortOsmId("node/01")).isNull();
        assertThat(NominatimClient.shortOsmId("node/")).isNull();
        assertThat(NominatimClient.shortOsmId("Node/1")).isNull();
        assertThat(NominatimClient.shortOsmId("node/1/2")).isNull();
        assertThat(NominatimClient.shortOsmId(null)).isNull();
    }

    private static NominatimClient nominatim(String baseUrl, Duration interval, Duration maxWait) {
        return new NominatimClient(new NominatimProperties(baseUrl, null, Duration.ofSeconds(2), interval, maxWait,
                10, Duration.ofHours(1)));
    }

    private static OsmPlaceDetails details(NominatimClient client, AtomicLong now) {
        return new OsmPlaceDetails(client, new OsmPlaceDetailsProperties(100, Duration.ofDays(1)), now::get);
    }

    private static void assertCode(org.assertj.core.api.ThrowableAssert.ThrowingCallable call, ErrorCode code) {
        assertThatThrownBy(call).isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(code));
    }
}
