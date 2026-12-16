package com.tripcanvas.api.place;

import java.util.Optional;

/** 이동 시간의 종류. 카카오가 하루 무료 건수를 종류마다 따로 준다(결정 0050). */
enum TravelMode {
    WALK("walk"),
    TRANSIT("transit");

    private final String label;

    TravelMode(String label) {
        this.label = label;
    }

    /** 요청의 {@code mode}, {@code route_call_count.mode}, 지표에 쓰는 이름. */
    String label() {
        return label;
    }

    static Optional<TravelMode> of(String label) {
        for (TravelMode mode : values()) {
            if (mode.label.equals(label)) {
                return Optional.of(mode);
            }
        }
        return Optional.empty();
    }
}
