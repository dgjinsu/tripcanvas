package com.tripcanvas.api.place;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 해외 장소 검색(Photon)을 부르는 설정({@code tripcanvas.photon}, 결정 0087).
 *
 * @param baseUrl Photon 주소. 비어 있으면 해외 장소 검색을 끈다. 테스트는 가짜 서버 주소로 바꾼다
 * @param timeout 연결과 응답을 기다리는 시간. 넘으면 502 {@code WORLD_SEARCH_UNAVAILABLE}이다
 */
@ConfigurationProperties("tripcanvas.photon")
record PhotonProperties(String baseUrl, Duration timeout) {

    boolean enabled() {
        return baseUrl != null && !baseUrl.isBlank();
    }
}
