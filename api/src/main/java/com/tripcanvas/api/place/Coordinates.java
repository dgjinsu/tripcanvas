package com.tripcanvas.api.place;

import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;

/** 요청으로 받은 위도와 경도를 확인한다. 범위 밖이면 400 {@code VALIDATION}이다. */
final class Coordinates {

    private Coordinates() {
    }

    static void check(String latName, double lat, String lngName, double lng) {
        if (!within(lat, 90)) {
            throw new ApiException(ErrorCode.VALIDATION, latName + ": -90~90 사이의 숫자다.");
        }
        if (!within(lng, 180)) {
            throw new ApiException(ErrorCode.VALIDATION, lngName + ": -180~180 사이의 숫자다.");
        }
    }

    private static boolean within(double value, double limit) {
        return Double.isFinite(value) && value >= -limit && value <= limit;
    }
}
