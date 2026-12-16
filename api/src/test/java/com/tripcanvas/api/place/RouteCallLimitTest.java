package com.tripcanvas.api.place;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.simple.JdbcClient;

/** 카카오 길찾기를 하루에 정한 만큼만 부르는지 본다(결정 0050). 시계를 먼 날짜에 세워 다른 테스트와 섞이지 않게 한다. */
@ApiIntegrationTest
class RouteCallLimitTest {

    /** 한국 시각 2031-05-01 12:00. */
    private static final Instant NOON = Instant.parse("2031-05-01T03:00:00Z");

    @Autowired
    JdbcClient jdbc;

    private final SimpleMeterRegistry registry = new SimpleMeterRegistry();

    @BeforeEach
    @AfterEach
    void forget() {
        jdbc.sql("delete from route_call_count where day between '2031-01-01' and '2031-12-31'").update();
    }

    @Test
    @DisplayName("종류마다 정한 만큼만 받고, 넘으면 429이고 더 세지 않는다")
    void stopsAtLimitPerMode() {
        RouteCallLimit limit = at(NOON, 2);

        limit.spend(TravelMode.WALK);
        limit.spend(TravelMode.WALK);
        assertExceeded(limit, TravelMode.WALK);
        assertExceeded(limit, TravelMode.WALK);
        limit.spend(TravelMode.TRANSIT);

        assertThat(counted("2031-05-01", TravelMode.WALK)).isEqualTo(2);
        assertThat(counted("2031-05-01", TravelMode.TRANSIT)).isEqualTo(1);
        assertThat(metric(TravelMode.WALK)).isEqualTo(2);
        assertThat(metric(TravelMode.TRANSIT)).isEqualTo(1);
    }

    @Test
    @DisplayName("서버를 다시 띄워도 이어서 센다")
    void survivesRestart() {
        at(NOON, 1).spend(TravelMode.WALK);

        assertExceeded(at(NOON, 1), TravelMode.WALK);
    }

    @Test
    @DisplayName("동시에 불러도 정한 만큼만 받는다")
    void concurrentCalls() throws Exception {
        RouteCallLimit limit = at(NOON, 25);
        List<Future<Boolean>> results = new ArrayList<>();
        int allowed = 0;
        try (ExecutorService pool = Executors.newFixedThreadPool(16)) {
            for (int i = 0; i < 100; i++) {
                results.add(pool.submit(() -> {
                    try {
                        limit.spend(TravelMode.TRANSIT);
                        return true;
                    } catch (ApiException e) {
                        assertThat(e.code()).isEqualTo(ErrorCode.ROUTE_QUOTA_EXCEEDED);
                        return false;
                    }
                }));
            }
            for (Future<Boolean> result : results) {
                allowed += result.get() ? 1 : 0;
            }
        }

        assertThat(allowed).isEqualTo(25);
        assertThat(counted("2031-05-01", TravelMode.TRANSIT)).isEqualTo(25);
        assertThat(metric(TravelMode.TRANSIT)).isEqualTo(25);
    }

    @Test
    @DisplayName("한국 시각 자정에 다시 채워진다. UTC 자정에는 채워지지 않는다")
    void refillsAtSeoulMidnight() {
        at(Instant.parse("2031-05-01T14:59:59Z"), 1).spend(TravelMode.WALK); // 한국 5월 1일 23:59:59

        at(Instant.parse("2031-05-01T15:00:00Z"), 1).spend(TravelMode.WALK); // 한국 5월 2일 00:00:00
        assertExceeded(at(Instant.parse("2031-05-02T00:00:00Z"), 1), TravelMode.WALK); // 한국 5월 2일 09:00:00

        assertThat(counted("2031-05-01", TravelMode.WALK)).isEqualTo(1);
        assertThat(counted("2031-05-02", TravelMode.WALK)).isEqualTo(1);
    }

    @Test
    @DisplayName("기본 상한은 900번이다. 카카오의 하루 무료 1,000건보다 적다")
    void defaultLimit() throws Exception {
        StandardEnvironment environment = new StandardEnvironment();
        new YamlPropertySourceLoader().load("application.yml", new ClassPathResource("application.yml"))
                .forEach(environment.getPropertySources()::addLast);

        RouteProperties defaults = Binder.get(environment).bind("tripcanvas.routes", RouteProperties.class).get();

        assertThat(defaults.dailyLimit()).isEqualTo(900);
    }

    /** 시계의 시간대는 UTC로 준다. 서버의 시간대와 상관없이 한국 날짜로 세야 한다. */
    private RouteCallLimit at(Instant now, int dailyLimit) {
        return new RouteCallLimit(jdbc, new RouteProperties(dailyLimit), registry, Clock.fixed(now, ZoneOffset.UTC));
    }

    private static void assertExceeded(RouteCallLimit limit, TravelMode mode) {
        assertThatThrownBy(() -> limit.spend(mode))
                .isInstanceOfSatisfying(ApiException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.ROUTE_QUOTA_EXCEEDED));
    }

    private int counted(String day, TravelMode mode) {
        return jdbc.sql("select calls from route_call_count where day = ? and mode = ?")
                .param(LocalDate.parse(day)).param(mode.label())
                .query(Integer.class).single();
    }

    private double metric(TravelMode mode) {
        return registry.get(RouteCallLimit.CALLS_METRIC).tag("mode", mode.label()).counter().count();
    }
}
