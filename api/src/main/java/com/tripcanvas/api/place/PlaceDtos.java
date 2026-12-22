package com.tripcanvas.api.place;

import java.util.List;

/** {@code /api/places}의 응답 모양(docs/architecture.md 'API > M3'). 빈 문자열은 {@code null}로 바꿔 담는다. */
public final class PlaceDtos {

    private PlaceDtos() {
    }

    /** 장소 하나. 카카오 키워드 검색 결과 한 줄을 옮긴다. */
    public record Place(
            String placeId,
            String name,
            String category,
            String address,
            String roadAddress,
            String phone,
            double lat,
            double lng,
            String placeUrl) {
    }

    /** {@code GET /api/places/search} 응답. {@code isEnd}면 다음 쪽이 없다. */
    public record PlaceSearchResponse(List<Place> places, boolean isEnd) {
    }

    /** {@code GET /api/places/address} 응답. 주소가 없는 좌표면 둘 다 {@code null}이다. */
    public record AddressResponse(String address, String roadAddress) {
    }

    /**
     * {@code GET /api/places/nearest-station} 응답. 반경 5km 안에 역이 없으면 셋 다 {@code null}이다.
     *
     * @param name 카카오가 주는 역 이름. 예: "해운대역 2호선"
     * @param distance 좌표에서 역까지 직선 거리(m)
     * @param walkMinutes 걸어서 걸리는 시간(분). {@link WalkingTime}의 식으로 거리에서 계산한다
     */
    public record NearestStationResponse(String name, Integer distance, Integer walkMinutes) {
    }

    /**
     * 해외 장소 하나(결정 0087). Photon이 찾은 OpenStreetMap 자료다. 이름과 좌표를 핀에 저장해도 된다(ODbL).
     *
     * @param osmId {@code node/123}, {@code way/123}, {@code relation/123}. openstreetmap.org 주소의 뒷부분이다
     * @param name 이름. 영어 이름이 있으면 그것이다. 이름이 없는 곳은 거리와 번지다
     * @param category 한국어 종류. 모르는 종류면 {@code null}이다
     * @param address 거리, 동네, 도시, 주, 나라를 쉼표로 이은 주소. 없으면 {@code null}이다
     * @param countryCode ISO 3166-1 alpha-2. 모르면 {@code null}이다
     */
    public record WorldPlace(String osmId, String name, String category, String address, double lat, double lng,
            String countryCode) {
    }

    /** {@code GET /api/places/world/search} 응답. 많아야 15개이고 다음 쪽이 없다. */
    public record WorldSearchResponse(List<WorldPlace> places) {
    }

    /** {@code GET /api/places/world/address} 응답. 주소가 없는 좌표면 {@code null}이다. */
    public record WorldAddressResponse(String address) {
    }

    /**
     * 해외 장소 하나의 영업시간, 전화, 웹사이트(결정 0105). OpenStreetMap 태그 그대로다. 없으면 {@code null}이다.
     * OpenStreetMap에 없는 장소도 세 값이 모두 {@code null}인 채로 온다.
     *
     * @param osmId 요청한 OSM id. {@code node/123} 꼴이다
     * @param openingHours {@code opening_hours} 태그. 문법은 화면이 해석한다
     * @param phone {@code phone}이나 {@code contact:phone} 태그. 번호가 여럿이면 {@code ;}로 이어져 있다
     * @param website {@code website}나 {@code contact:website} 태그. http(s) 주소만 준다
     */
    public record WorldPlaceDetails(String osmId, String openingHours, String phone, String website) {
    }

    /** {@code GET /api/places/world/details} 응답. 요청한 id마다 하나씩, 요청한 차례다. */
    public record WorldPlaceDetailsResponse(List<WorldPlaceDetails> places) {
    }

    /** 이동 시간을 구한 결과. */
    public enum TravelTimeStatus {
        /** 길이 있다. */
        OK,
        /** 길이 없다. 너무 멀거나, 근처에 길이나 정류장이 없다. */
        NO_ROUTE,
        /** 두 자리가 같다. */
        SAME_PLACE
    }

    /**
     * {@code GET /api/places/travel-time} 응답. {@code OK}가 아니면 나머지가 모두 {@code null}이다.
     *
     * @param seconds 걸리는 시간(초)
     * @param meters 가는 거리(m). 직선 거리가 아니라 길을 따라간 거리다
     * @param transfers 갈아타는 횟수. 걷기면 {@code null}이다
     */
    public record TravelTimeResponse(TravelTimeStatus status, Integer seconds, Integer meters, Integer transfers) {

        static TravelTimeResponse ok(int seconds, int meters, Integer transfers) {
            return new TravelTimeResponse(TravelTimeStatus.OK, seconds, meters, transfers);
        }

        static TravelTimeResponse noRoute() {
            return new TravelTimeResponse(TravelTimeStatus.NO_ROUTE, null, null, null);
        }

        static TravelTimeResponse samePlace() {
            return new TravelTimeResponse(TravelTimeStatus.SAME_PLACE, null, null, null);
        }
    }
}
