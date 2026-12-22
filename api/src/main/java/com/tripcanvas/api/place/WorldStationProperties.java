package com.tripcanvas.api.place;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 해외 숙소의 가까운 역 찾기 설정({@code tripcanvas.world-station}, 결정 0106). Photon 주소는 해외 장소 검색의
 * {@code tripcanvas.photon.base-url}을 같이 쓴다.
 *
 * @param timeout 연결과 응답을 기다리는 시간. 넘으면 502 {@code WORLD_SEARCH_UNAVAILABLE}이다
 * @param minInterval 서버 전체에서 부르는 최소 간격
 * @param maxWait 차례를 기다리는 가장 긴 시간. 넘으면 부르지 않고 503 {@code WORLD_STATION_BUSY}이다
 * @param cacheSize 기억하는 자리 수. 넘으면 가장 오래 안 쓴 것부터 버린다
 * @param cacheTtl 찾은 역을 기억하는 시간
 */
@ConfigurationProperties("tripcanvas.world-station")
record WorldStationProperties(Duration timeout, Duration minInterval, Duration maxWait, int cacheSize,
        Duration cacheTtl) {

    WorldStationProperties {
        if (timeout == null || minInterval == null || maxWait == null || cacheTtl == null || cacheSize < 0) {
            throw new IllegalArgumentException(
                    "tripcanvas.world-station: timeout, min-interval, max-wait, cache-ttl을 정하고 cache-size는 0 이상이다.");
        }
    }
}
