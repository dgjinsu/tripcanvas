package com.tripcanvas.api.trip;

import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 여행 설정({@code tripcanvas.trips}, 결정 0053).
 *
 * @param maxPerOwner 한 사람이 가질 수 있는 여행의 수. 만든 여행만 세고 초대받은 여행은 세지 않는다. 넘으면 409 {@code TRIP_LIMIT_EXCEEDED}다
 */
@ConfigurationProperties("tripcanvas.trips")
record TripProperties(int maxPerOwner) {

    TripProperties {
        if (maxPerOwner < 1) {
            throw new IllegalArgumentException("tripcanvas.trips.max-per-owner: 1 이상이다.");
        }
    }
}
