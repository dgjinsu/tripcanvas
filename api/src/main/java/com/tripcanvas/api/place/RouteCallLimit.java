package com.tripcanvas.api.place;

import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * 카카오 길찾기를 종류마다 하루 {@code daily-limit}번까지만 부르게 한다(결정 0050). 횟수는 {@code route_call_count}에 있다(V7).
 *
 * <p>무료 건수를 넘으면 돈이 들 수 있어서 {@code RateLimiter}처럼 메모리에 세지 않는다. 서버를 다시 띄워도 이어서 센다.
 */
@Component
class RouteCallLimit {

    static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");

    /** 카카오 길찾기를 부른 횟수. {@code mode}는 {@link TravelMode}의 이름이다. */
    static final String CALLS_METRIC = "tripcanvas.kakao.route.calls";

    private final JdbcClient jdbc;
    private final int dailyLimit;
    private final MeterRegistry registry;
    private final Clock clock;

    @Autowired
    RouteCallLimit(JdbcClient jdbc, RouteProperties properties, MeterRegistry registry) {
        this(jdbc, properties, registry, Clock.system(SEOUL));
    }

    RouteCallLimit(JdbcClient jdbc, RouteProperties properties, MeterRegistry registry, Clock clock) {
        this.jdbc = jdbc;
        this.dailyLimit = properties.dailyLimit();
        this.registry = registry;
        this.clock = clock.withZone(SEOUL);
        // 처음 부르기 전에도 0으로 보이게 한다. 없다가 생긴 지표는 Prometheus가 첫 증가를 세지 못한다.
        for (TravelMode mode : TravelMode.values()) {
            calls(mode);
        }
    }

    /**
     * 카카오를 부르기 바로 전에 한 번을 쓴다. 오늘 몫이 없으면 429 {@code ROUTE_QUOTA_EXCEEDED}다.
     *
     * <p>확인과 더하기가 SQL 한 문장이다. 동시에 불러도 같은 행을 차례로 고치므로 상한을 넘지 않는다.
     * 카카오가 실패해도 돌려놓지 않는다. 카카오가 그 호출을 셌는지 알 수 없다.
     */
    void spend(TravelMode mode) {
        int counted = jdbc.sql("""
                        insert into route_call_count as c (day, mode, calls)
                        values (:day, :mode, 1)
                        on conflict (day, mode) do update
                           set calls = c.calls + 1
                         where c.calls < :dailyLimit
                        """)
                .param("day", LocalDate.now(clock))
                .param("mode", mode.label())
                .param("dailyLimit", dailyLimit)
                .update();
        if (counted == 0) {
            throw new ApiException(ErrorCode.ROUTE_QUOTA_EXCEEDED,
                    "오늘 부를 수 있는 길찾기를 다 썼다. 한국 시각으로 자정이 지나면 다시 부를 수 있다.");
        }
        calls(mode).increment();
    }

    private Counter calls(TravelMode mode) {
        return Counter.builder(CALLS_METRIC)
                .description("카카오 길찾기를 부른 횟수")
                .tag("mode", mode.label())
                .register(registry);
    }
}
