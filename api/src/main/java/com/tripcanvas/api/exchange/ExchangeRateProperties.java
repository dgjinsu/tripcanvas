package com.tripcanvas.api.exchange;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 가계부의 환율(Frankfurter)을 부르는 설정({@code tripcanvas.exchange-rate}, 결정 0094).
 *
 * @param baseUrl Frankfurter 주소. 비어 있으면 환율 불러오기를 끈다. 테스트는 가짜 서버 주소로 바꾼다
 * @param timeout 연결과 응답을 기다리는 시간. 넘으면 502 {@code EXCHANGE_RATE_UNAVAILABLE}이다
 * @param cacheTtl 받은 환율을 통화마다 메모리에 두는 시간
 */
@ConfigurationProperties("tripcanvas.exchange-rate")
record ExchangeRateProperties(String baseUrl, Duration timeout, Duration cacheTtl) {

    ExchangeRateProperties {
        if (timeout == null || cacheTtl == null || cacheTtl.isNegative()) {
            throw new IllegalArgumentException("tripcanvas.exchange-rate: timeout과 cache-ttl을 정한다.");
        }
    }

    boolean enabled() {
        return baseUrl != null && !baseUrl.isBlank();
    }
}
