package com.tripcanvas.api.place;

import java.util.Map;

/**
 * OpenStreetMap 태그를 검색 결과에 보여 줄 한국어 종류로 바꾼다(결정 0087). 모르는 태그는 {@code null}이다.
 * 핀의 카테고리를 미리 고르는 데는 쓰지 않는다. 카테고리는 사람이 고른다.
 */
final class OsmCategories {

    /** {@code 키=값}마다의 이름. */
    private static final Map<String, String> BY_TAG = Map.ofEntries(
            Map.entry("amenity=restaurant", "음식점"),
            Map.entry("amenity=fast_food", "패스트푸드"),
            Map.entry("amenity=food_court", "푸드코트"),
            Map.entry("amenity=cafe", "카페"),
            Map.entry("amenity=bar", "술집"),
            Map.entry("amenity=pub", "술집"),
            Map.entry("amenity=ice_cream", "아이스크림"),
            Map.entry("amenity=marketplace", "시장"),
            Map.entry("amenity=place_of_worship", "종교 시설"),
            Map.entry("amenity=theatre", "극장"),
            Map.entry("amenity=cinema", "영화관"),
            Map.entry("amenity=bus_station", "버스 터미널"),
            Map.entry("amenity=ferry_terminal", "여객선 터미널"),
            Map.entry("amenity=hospital", "병원"),
            Map.entry("amenity=pharmacy", "약국"),
            Map.entry("tourism=hotel", "숙소"),
            Map.entry("tourism=hostel", "숙소"),
            Map.entry("tourism=guest_house", "숙소"),
            Map.entry("tourism=motel", "숙소"),
            Map.entry("tourism=apartment", "숙소"),
            Map.entry("tourism=camp_site", "캠핑장"),
            Map.entry("tourism=attraction", "관광지"),
            Map.entry("tourism=museum", "박물관"),
            Map.entry("tourism=gallery", "미술관"),
            Map.entry("tourism=viewpoint", "전망대"),
            Map.entry("tourism=theme_park", "테마파크"),
            Map.entry("tourism=zoo", "동물원"),
            Map.entry("tourism=aquarium", "수족관"),
            Map.entry("railway=station", "역"),
            Map.entry("railway=halt", "역"),
            Map.entry("railway=subway_entrance", "지하철 출입구"),
            Map.entry("public_transport=station", "역"),
            Map.entry("aeroway=aerodrome", "공항"),
            Map.entry("aeroway=terminal", "공항 터미널"),
            Map.entry("shop=mall", "쇼핑몰"),
            Map.entry("shop=department_store", "백화점"),
            Map.entry("shop=supermarket", "마트"),
            Map.entry("shop=convenience", "편의점"),
            Map.entry("leisure=park", "공원"),
            Map.entry("leisure=garden", "정원"),
            Map.entry("leisure=beach_resort", "해변"),
            Map.entry("natural=beach", "해변"),
            Map.entry("natural=peak", "산"),
            Map.entry("place=city", "도시"),
            Map.entry("place=town", "도시"),
            Map.entry("place=village", "마을"),
            Map.entry("place=suburb", "동네"),
            Map.entry("place=neighbourhood", "동네"),
            Map.entry("place=island", "섬"),
            Map.entry("boundary=administrative", "지역"));

    /** 값과 상관없이 키만으로 정하는 이름. */
    private static final Map<String, String> BY_KEY = Map.of(
            "shop", "가게",
            "historic", "유적",
            "highway", "길",
            "building", "건물");

    private OsmCategories() {
    }

    static String label(String key, String value) {
        if (key == null) {
            return null;
        }
        String exact = value == null ? null : BY_TAG.get(key + "=" + value);
        return exact != null ? exact : BY_KEY.get(key);
    }
}
