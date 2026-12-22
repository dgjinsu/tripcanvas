package com.tripcanvas.api.place;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 해외 장소의 영업시간·전화·웹사이트 설정({@code tripcanvas.osm-details}, 결정 0105).
 * 부르는 곳은 Nominatim이라 주소, 연락 메일, 시간 제한, 간격은 {@code tripcanvas.nominatim}을 같이 쓴다.
 *
 * @param cacheSize 기억하는 장소 수. 넘으면 가장 오래 안 쓴 것부터 버린다
 * @param cacheTtl 받은 값을 기억하는 시간
 */
@ConfigurationProperties("tripcanvas.osm-details")
record OsmPlaceDetailsProperties(int cacheSize, Duration cacheTtl) {

    OsmPlaceDetailsProperties {
        if (cacheTtl == null || cacheSize < 0) {
            throw new IllegalArgumentException("tripcanvas.osm-details: cache-ttl을 정하고 cache-size는 0 이상이다.");
        }
    }
}
