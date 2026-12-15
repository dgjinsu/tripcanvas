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
}
