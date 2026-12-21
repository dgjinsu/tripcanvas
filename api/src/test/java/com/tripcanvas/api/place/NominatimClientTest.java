package com.tripcanvas.api.place;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.tripcanvas.api.FakeKakaoLocalServer;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.place.PhotonClient.Bias;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 스프링 없이 보는 Nominatim 대행의 규칙(결정 0096). 가짜 서버를 따로 띄운다. */
class NominatimClientTest {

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
        server.reply(SEARCH, 200, "[]");
    }

    @Test
    @DisplayName("주소가 비어 있으면 부르지 않고 502 WORLD_SEARCH_UNAVAILABLE이다")
    void disabledWhenBaseUrlBlank() {
        for (String blank : new String[] {null, "", "   "}) {
            NominatimClient client = new NominatimClient(properties(blank, null, Duration.ZERO, Duration.ZERO));
            assertCode(() -> client.search("도쿄 타워", null), ErrorCode.WORLD_SEARCH_UNAVAILABLE);
        }
    }

    @Test
    @DisplayName("서버 전체에서 간격을 지킨다. 바로 이어 부르면 두 번째는 간격만큼 기다렸다 부른다")
    void spacesRealCalls() {
        NominatimClient client = new NominatimClient(
                properties(server.baseUrl(), null, Duration.ofMillis(400), Duration.ofSeconds(2)));

        long started = System.nanoTime();
        client.search("도쿄 타워", null);
        client.search("에펠탑", null);
        Duration elapsed = Duration.ofNanos(System.nanoTime() - started);

        assertThat(server.requests()).hasSize(2);
        assertThat(elapsed).isGreaterThanOrEqualTo(Duration.ofMillis(390));
    }

    @Test
    @DisplayName("차례가 최대 대기보다 늦으면 부르지 않고 503 WORLD_SEARCH_BUSY다. 기억한 결과는 차례 없이 답한다")
    void busyWhenQueueIsLong() {
        NominatimClient client = new NominatimClient(
                properties(server.baseUrl(), null, Duration.ofSeconds(10), Duration.ofSeconds(1)));

        client.search("도쿄 타워", null);
        assertCode(() -> client.search("에펠탑", null), ErrorCode.WORLD_SEARCH_BUSY);
        client.search("도쿄 타워", null);

        assertThat(server.requests()).hasSize(1);
    }

    @Test
    @DisplayName("같은 검색은 기간 동안 기억한 결과로 답한다. 공백, 대소문자, 한글 조합만 다른 검색도 같다. 기간이 지나면 다시 부른다")
    void cachesUntilTtl() {
        AtomicLong now = new AtomicLong();
        NominatimClient client = new NominatimClient(
                new NominatimProperties(server.baseUrl(), null, Duration.ofSeconds(2), Duration.ZERO, Duration.ZERO,
                        10, Duration.ofHours(24)), now::get);

        client.search("도쿄 타워 Tokyo", null);
        client.search("  도쿄   타워 tokyo ", null);
        // 'ㄷ+ㅗ'처럼 풀어 쓴 한글(NFD)도 같은 글자로 본다.
        client.search(java.text.Normalizer.normalize("도쿄 타워 TOKYO", java.text.Normalizer.Form.NFD), null);
        assertThat(server.requests()).hasSize(1);
        assertThat(server.requests().getFirst().query()).containsEntry("q", "도쿄 타워 Tokyo");

        client.search("도쿄 타워 Tokyo", new Bias(35.6586, 139.7454, 10));
        assertThat(server.requests()).hasSize(2);

        now.addAndGet(Duration.ofHours(24).toNanos());
        client.search("도쿄 타워 Tokyo", null);
        assertThat(server.requests()).hasSize(3);
    }

    @Test
    @DisplayName("기억하는 수를 넘으면 가장 오래 안 쓴 것부터 버린다. 실패는 기억하지 않는다")
    void evictsLeastRecentlyUsed() {
        NominatimClient client = new NominatimClient(
                new NominatimProperties(server.baseUrl(), null, Duration.ofSeconds(2), Duration.ZERO, Duration.ZERO,
                        2, Duration.ofHours(1)));

        client.search("가", null);
        client.search("나", null);
        client.search("가", null);
        client.search("다", null);
        client.search("가", null);
        assertThat(server.requests()).hasSize(3);
        client.search("나", null);
        assertThat(server.requests()).hasSize(4);

        server.reply(SEARCH, 500, "{}");
        assertCode(() -> client.search("라", null), ErrorCode.WORLD_SEARCH_UNAVAILABLE);
        server.reply(SEARCH, 200, "[]");
        client.search("라", null);
        assertThat(server.requests()).hasSize(6);
    }

    @Test
    @DisplayName("운영자가 연락 주소를 정하면 email로 보낸다")
    void sendsEmailWhenSet() {
        NominatimClient client = new NominatimClient(
                properties(server.baseUrl(), "ops@example.test", Duration.ZERO, Duration.ZERO));

        client.search("도쿄 타워", null);

        assertThat(server.requests().getFirst().query()).containsEntry("email", "ops@example.test");
    }

    @Test
    @DisplayName("timeout 안에 답하지 않으면 502 WORLD_SEARCH_UNAVAILABLE이다")
    void timeout() {
        NominatimClient client = new NominatimClient(new NominatimProperties(server.baseUrl(), null,
                Duration.ofMillis(500), Duration.ZERO, Duration.ZERO, 10, Duration.ofHours(1)));
        server.hang(SEARCH);

        long started = System.nanoTime();
        assertCode(() -> client.search("도쿄 타워", null), ErrorCode.WORLD_SEARCH_UNAVAILABLE);
        Duration elapsed = Duration.ofNanos(System.nanoTime() - started);

        assertThat(elapsed).isBetween(Duration.ofMillis(450), Duration.ofSeconds(5));
    }

    @Test
    @DisplayName("앞에 둘 영역은 가운데에서 180/2^zoom도씩이고 지도 끝에서 자른다")
    void viewbox() {
        assertThat(NominatimClient.viewbox(new Bias(34.6937, 135.5, 10)))
                .isEqualTo("135.3242,34.5179,135.6758,34.8695");
        assertThat(NominatimClient.viewbox(new Bias(89.9, 179.95, 1))).isEqualTo("89.95,-0.1,180,90");
    }

    @Test
    @DisplayName("OSM id는 node·way·relation과 양수만 받는다")
    void osmId() {
        assertThat(NominatimClient.osmId("node", 1L)).isEqualTo("node/1");
        assertThat(NominatimClient.osmId("way", 22L)).isEqualTo("way/22");
        assertThat(NominatimClient.osmId("relation", 333L)).isEqualTo("relation/333");
        assertThat(NominatimClient.osmId("N", 1L)).isNull();
        assertThat(NominatimClient.osmId("node", 0L)).isNull();
        assertThat(NominatimClient.osmId(null, 1L)).isNull();
        assertThat(NominatimClient.osmId("node", null)).isNull();
    }

    private static NominatimProperties properties(String baseUrl, String email, Duration interval, Duration maxWait) {
        return new NominatimProperties(baseUrl, email, Duration.ofSeconds(2), interval, maxWait, 100,
                Duration.ofHours(1));
    }

    private static void assertCode(org.assertj.core.api.ThrowableAssert.ThrowingCallable call, ErrorCode code) {
        assertThatThrownBy(call).isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(code));
    }
}
