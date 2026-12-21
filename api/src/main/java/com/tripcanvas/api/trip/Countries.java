package com.tripcanvas.api.trip;

import java.util.Locale;
import java.util.Set;

/** 여행의 나라(결정 0088). ISO 3166-1 alpha-2 코드만 받는다. 어떤 나라를 고를 수 있는지는 화면이 정한다. */
public final class Countries {

    /** 국내 여행. 카카오 지도와 검색을 쓴다. */
    public static final String DOMESTIC = "KR";

    private static final Set<String> KNOWN = Locale.getISOCountries(Locale.IsoCountryCode.PART1_ALPHA2);

    private Countries() {
    }

    /** ISO 3166-1 alpha-2 대문자 코드면 {@code true}다. */
    public static boolean isKnown(String code) {
        return code != null && KNOWN.contains(code);
    }
}
