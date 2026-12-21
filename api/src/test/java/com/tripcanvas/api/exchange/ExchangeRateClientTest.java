package com.tripcanvas.api.exchange;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.tripcanvas.api.FakeKakaoLocalServer;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 서버 없이 보는 환율 대행의 규칙(결정 0094). */
class ExchangeRateClientTest {

    @Test
    @DisplayName("주소가 비어 있으면 부르지 않고 502 EXCHANGE_RATE_UNAVAILABLE이다. 서버는 뜬다")
    void disabledWhenBaseUrlBlank() {
        for (String blank : new String[] {null, "", "   "}) {
            ExchangeRateClient client = new ExchangeRateClient(
                    new ExchangeRateProperties(blank, Duration.ofSeconds(3), Duration.ofHours(1)));
            assertThatThrownBy(() -> client.rate("JPY"))
                    .isInstanceOfSatisfying(ApiException.class,
                            e -> assertThat(e.code()).isEqualTo(ErrorCode.EXCHANGE_RATE_UNAVAILABLE));
        }
    }

    @Test
    @DisplayName("받은 값은 cache-ttl 동안만 쓴다. 지나면 다시 부른다")
    void keepsForTtl() {
        MutableClock clock = new MutableClock(Instant.parse("2026-12-21T00:00:00Z"));
        try (FakeKakaoLocalServer frankfurter = FakeKakaoLocalServer.start()) {
            frankfurter.reply("/v2/rate/JPY/KRW", 200,
                    "{\"date\": \"2026-12-21\", \"base\": \"JPY\", \"quote\": \"KRW\", \"rate\": 8.3145}");
            ExchangeRateClient client = new ExchangeRateClient(
                    new ExchangeRateProperties(frankfurter.baseUrl(), Duration.ofSeconds(3), Duration.ofHours(1)),
                    clock);

            assertThat(client.rate("JPY")).isEqualTo(
                    new ExchangeRateResponse("JPY", new BigDecimal("8.3145"), "2026-12-21"));
            clock.now = clock.now.plus(Duration.ofMinutes(59));
            client.rate("JPY");
            assertThat(frankfurter.requests()).hasSize(1);

            frankfurter.reply("/v2/rate/JPY/KRW", 200,
                    "{\"date\": \"2026-12-22\", \"base\": \"JPY\", \"quote\": \"KRW\", \"rate\": 8.4}");
            clock.now = clock.now.plus(Duration.ofMinutes(1));
            assertThat(client.rate("JPY").date()).isEqualTo("2026-12-22");
            assertThat(frankfurter.requests()).hasSize(2);
        }
    }

    @Test
    @DisplayName("범위의 끝은 받는다")
    void rangeEnds() {
        assertThat(ExchangeRateClient.check("XAU",
                new ExchangeRateClient.Body("2026-12-21", "XAU", "KRW", new BigDecimal("100000.000"))).rate())
                .isEqualTo(new BigDecimal("100000"));
        assertThat(ExchangeRateClient.check("IRR",
                new ExchangeRateClient.Body("2026-12-21", "IRR", "KRW", new BigDecimal("0.000001"))).rate())
                .isEqualTo(new BigDecimal("0.000001"));
    }

    private static final class MutableClock extends Clock {

        Instant now;

        MutableClock(Instant now) {
            this.now = now;
        }

        @Override
        public ZoneOffset getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
