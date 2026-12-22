package com.tripcanvas.api.place;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.tripcanvas.api.FakeKakaoLocalServer;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import java.time.Duration;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 스프링 없이 보는 해외 가까운 역 찾기의 규칙(결정 0106). 가짜 서버를 따로 띄운다. */
class WorldStationClientTest {

    private static final String REVERSE = WorldStationClient.REVERSE_PATH;
    private static final String NONE = "{\"features\": []}";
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
        server.reply(REVERSE, 200, NONE);
    }

    @Test
    @DisplayName("Photon 주소가 비어 있으면 부르지 않고 502 WORLD_SEARCH_UNAVAILABLE이다")
    void disabledWhenBaseUrlBlank() {
        for (String blank : new String[] {null, "", "   "}) {
            WorldStationClient client = new WorldStationClient(new PhotonProperties(blank, Duration.ofSeconds(2)),
                    properties(Duration.ZERO, Duration.ZERO, 10, Duration.ofDays(7)));
            assertCode(() -> client.nearestStation(48.8584, 2.2945), ErrorCode.WORLD_SEARCH_UNAVAILABLE);
        }
        assertThat(server.requests()).isEmpty();
    }

    @Test
    @DisplayName("서버 전체에서 간격을 지킨다. 바로 이어 부르면 두 번째는 간격만큼 기다렸다 부른다")
    void spacesRealCalls() {
        WorldStationClient client = client(properties(Duration.ofMillis(400), Duration.ofSeconds(2), 10,
                Duration.ofDays(7)));

        long started = System.nanoTime();
        client.nearestStation(48.8584, 2.2945);
        client.nearestStation(35.6938, 139.7034);
        Duration elapsed = Duration.ofNanos(System.nanoTime() - started);

        assertThat(server.requests()).hasSize(2);
        assertThat(elapsed).isGreaterThanOrEqualTo(Duration.ofMillis(390));
    }

    @Test
    @DisplayName("차례가 최대 대기보다 늦으면 부르지 않고 503 WORLD_STATION_BUSY다. 기억한 자리는 차례 없이 답한다")
    void busyWhenQueueIsLong() {
        WorldStationClient client = client(properties(Duration.ofSeconds(10), Duration.ofSeconds(1), 10,
                Duration.ofDays(7)));

        client.nearestStation(48.8584, 2.2945);
        assertCode(() -> client.nearestStation(35.6938, 139.7034), ErrorCode.WORLD_STATION_BUSY);
        client.nearestStation(48.85841, 2.29449);

        assertThat(server.requests()).hasSize(1);
    }

    @Test
    @DisplayName("같은 자리는 기간 동안 기억한 결과로 답한다. 소수 넷째 자리까지 같으면 같은 자리다. 기간이 지나면 다시 부른다")
    void cachesUntilTtl() {
        AtomicLong now = new AtomicLong();
        WorldStationClient client = new WorldStationClient(
                new PhotonProperties(server.baseUrl(), Duration.ofSeconds(2)),
                properties(Duration.ZERO, Duration.ZERO, 10, Duration.ofDays(7)), now::get);

        client.nearestStation(48.85841, 2.29449);
        client.nearestStation(48.85839, 2.29451);
        assertThat(server.requests()).hasSize(1);
        assertThat(server.requests().getFirst().query())
                .containsEntry("lat", "48.8584")
                .containsEntry("lon", "2.2945");

        client.nearestStation(48.8586, 2.2945);
        assertThat(server.requests()).hasSize(2);

        now.addAndGet(Duration.ofDays(7).toNanos());
        client.nearestStation(48.8584, 2.2945);
        assertThat(server.requests()).hasSize(3);
    }

    @Test
    @DisplayName("기억하는 수를 넘으면 가장 오래 안 쓴 것부터 버린다. 실패는 기억하지 않는다")
    void evictsLeastRecentlyUsed() {
        WorldStationClient client = client(properties(Duration.ZERO, Duration.ZERO, 2, Duration.ofHours(1)));

        client.nearestStation(1, 1);
        client.nearestStation(2, 2);
        client.nearestStation(1, 1);
        client.nearestStation(3, 3);
        client.nearestStation(1, 1);
        assertThat(server.requests()).hasSize(3);
        client.nearestStation(2, 2);
        assertThat(server.requests()).hasSize(4);

        server.reply(REVERSE, 500, "{}");
        assertCode(() -> client.nearestStation(4, 4), ErrorCode.WORLD_SEARCH_UNAVAILABLE);
        server.reply(REVERSE, 200, NONE);
        client.nearestStation(4, 4);
        assertThat(server.requests()).hasSize(6);
    }

    @Test
    @DisplayName("기억하는 수가 0이면 기억하지 않는다")
    void noCache() {
        WorldStationClient client = client(properties(Duration.ZERO, Duration.ZERO, 0, Duration.ofDays(7)));

        client.nearestStation(1, 1);
        client.nearestStation(1, 1);

        assertThat(server.requests()).hasSize(2);
    }

    @Test
    @DisplayName("timeout 안에 답하지 않으면 502 WORLD_SEARCH_UNAVAILABLE이다")
    void timeout() {
        WorldStationClient client = new WorldStationClient(
                new PhotonProperties(server.baseUrl(), Duration.ofSeconds(2)),
                new WorldStationProperties(Duration.ofMillis(500), Duration.ZERO, Duration.ZERO, 10,
                        Duration.ofDays(7)));
        server.hang(REVERSE);

        long started = System.nanoTime();
        assertCode(() -> client.nearestStation(48.8584, 2.2945), ErrorCode.WORLD_SEARCH_UNAVAILABLE);
        Duration elapsed = Duration.ofNanos(System.nanoTime() - started);

        assertThat(elapsed).isBetween(Duration.ofMillis(450), Duration.ofSeconds(5));
    }

    @Test
    @DisplayName("좌표는 소수 넷째 자리에서 반올림한다")
    void round() {
        assertThat(WorldStationClient.round(35.69385)).isEqualTo(35.6939);
        assertThat(WorldStationClient.round(-155.99694)).isEqualTo(-155.9969);
        assertThat(WorldStationClient.round(2.29449)).isEqualTo(2.2945);
    }

    private static WorldStationClient client(WorldStationProperties properties) {
        return new WorldStationClient(new PhotonProperties(server.baseUrl(), Duration.ofSeconds(2)), properties);
    }

    private static WorldStationProperties properties(Duration interval, Duration maxWait, int cacheSize,
            Duration cacheTtl) {
        return new WorldStationProperties(Duration.ofSeconds(2), interval, maxWait, cacheSize, cacheTtl);
    }

    private static void assertCode(org.assertj.core.api.ThrowableAssert.ThrowingCallable call, ErrorCode code) {
        assertThatThrownBy(call).isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(code));
    }
}
