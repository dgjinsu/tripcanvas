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
}
