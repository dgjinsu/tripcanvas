package com.tripcanvas.api.place;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 한국어로 찾는 해외 장소 검색(Nominatim)을 부르는 설정({@code tripcanvas.nominatim}, 결정 0096).
 *
 * @param baseUrl Nominatim 주소. 비어 있으면 한국어 검색을 끈다. 테스트는 가짜 서버 주소로 바꾼다
 * @param email 공개 서버가 연락할 주소. 비어 있으면 보내지 않는다. 운영자가 정한다
 * @param timeout 연결과 응답을 기다리는 시간. 넘으면 502 {@code WORLD_SEARCH_UNAVAILABLE}이다
 * @param minInterval 서버 전체에서 부르는 최소 간격. 공개 서버는 1초에 한 번까지다
 * @param maxWait 차례를 기다리는 가장 긴 시간. 넘으면 부르지 않고 503 {@code WORLD_SEARCH_BUSY}이다
 * @param cacheSize 기억하는 검색 결과 수. 넘으면 가장 오래 안 쓴 것부터 버린다
 * @param cacheTtl 검색 결과를 기억하는 시간
 */
@ConfigurationProperties("tripcanvas.nominatim")
record NominatimProperties(String baseUrl, String email, Duration timeout, Duration minInterval, Duration maxWait,
        int cacheSize, Duration cacheTtl) {

    NominatimProperties {
        if (timeout == null || minInterval == null || maxWait == null || cacheTtl == null || cacheSize < 0) {
            throw new IllegalArgumentException(
                    "tripcanvas.nominatim: timeout, min-interval, max-wait, cache-ttl을 정하고 cache-size는 0 이상이다.");
        }
    }

    boolean enabled() {
        return baseUrl != null && !baseUrl.isBlank();
    }
}
