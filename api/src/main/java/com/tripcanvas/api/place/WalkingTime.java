package com.tripcanvas.api.place;

/**
 * 직선 거리로 걸어서 걸리는 시간을 어림한다(결정 0023). 경로 조회 API를 부르지 않는다.
 *
 * <p>{@code 분 = ⌈직선 거리(m) × 1.3 ÷ 67⌉}, 가장 짧아도 1분이다.
 * 67m/분은 시속 4km다. 1.3은 길이 굽어 직선보다 길어지는 정도다.
 */
final class WalkingTime {

    static final double DETOUR = 1.3;
    static final double METERS_PER_MINUTE = 67;

    private static final double EARTH_RADIUS_METERS = 6_371_000;

    private WalkingTime() {
    }

    static int minutes(int straightMeters) {
        return Math.max(1, (int) Math.ceil(straightMeters * DETOUR / METERS_PER_MINUTE));
    }

    /** 두 좌표 사이의 직선 거리(m). 하버사인 공식이다. */
    static double straightMeters(double lat1, double lng1, double lat2, double lng2) {
        double dLat = Math.toRadians(lat2 - lat1);
        double dLng = Math.toRadians(lng2 - lng1);
        double a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
        return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a)));
    }
}
