package com.tripcanvas.api.trip;

import java.time.ZoneId;
import java.util.Set;

/**
 * 여행의 시간대(결정 0095). IANA 시간대 이름만 받는다.
 * 그 나라에서 고를 수 있는 시간대인지는 화면이 정한다. 나라와 맞지 않는 값은 화면이 지역 글로 다시 짐작한다.
 */
public final class TimeZones {

    /** DB 칸의 길이. IANA 이름은 이보다 짧다. */
    public static final int MAX_LENGTH = 64;

    private static final Set<String> KNOWN = ZoneId.getAvailableZoneIds();

    private TimeZones() {
    }

    /** JDK가 아는 지역 시간대 이름이면 {@code true}다. {@code +09:00} 같은 고정 오프셋은 받지 않는다. */
    public static boolean isKnown(String zone) {
        return zone != null && zone.length() <= MAX_LENGTH && KNOWN.contains(zone);
    }
}
