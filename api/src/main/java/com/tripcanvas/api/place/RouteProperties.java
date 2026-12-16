package com.tripcanvas.api.place;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 이동 시간 설정({@code tripcanvas.routes}, 결정 0050).
 *
 * @param dailyLimit 종류(걷기, 대중교통)마다 하루에 카카오를 부르는 횟수. 넘으면 429 {@code ROUTE_QUOTA_EXCEEDED}다
 */
@ConfigurationProperties("tripcanvas.routes")
record RouteProperties(int dailyLimit) {

    RouteProperties {
        if (dailyLimit < 1) {
            throw new IllegalArgumentException("tripcanvas.routes.daily-limit: 1 이상이다.");
        }
    }
}
