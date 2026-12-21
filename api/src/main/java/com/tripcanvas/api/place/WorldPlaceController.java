package com.tripcanvas.api.place;

import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.limit.RateLimitGroup;
import com.tripcanvas.api.limit.RateLimited;
import com.tripcanvas.api.place.PhotonClient.Bias;
import com.tripcanvas.api.place.PlaceDtos.WorldAddressResponse;
import com.tripcanvas.api.place.PlaceDtos.WorldSearchResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 해외 여행의 장소 검색과 좌표로 주소 찾기(결정 0087). OpenStreetMap 자료를 찾는 Photon을 대신 부른다.
 *
 * <p>참여자 토큰으로 부른다. 편집과 보기 권한 모두 된다. 토큰의 여행은 보지 않는다.
 * 카카오 장소 API와 따로 센다. 공용 서버를 나눠 쓰기 때문이다.
 */
@RestController
@RequestMapping("/api/places/world")
@RateLimited(RateLimitGroup.WORLD_PLACES)
class WorldPlaceController {

    static final int MIN_ZOOM = 1;
    static final int MAX_ZOOM = 18;
    /** {@code zoom}을 보내지 않았을 때. 도시 하나쯤을 가깝게 본다. */
    static final int DEFAULT_ZOOM = 10;

    private final PhotonClient photon;

    WorldPlaceController(PhotonClient photon) {
        this.photon = photon;
    }

    /** {@code lat}, {@code lng}, {@code zoom}은 선택이다. 있으면 그 자리 가까운 결과를 먼저 준다. */
    @GetMapping("/search")
    WorldSearchResponse search(@RequestParam String query, @RequestParam(required = false) Double lat,
            @RequestParam(required = false) Double lng, @RequestParam(required = false) Integer zoom) {
        String trimmed = query.strip();
        if (trimmed.isEmpty() || trimmed.length() > PlaceController.MAX_QUERY_LENGTH) {
            throw new ApiException(ErrorCode.VALIDATION, "query: 앞뒤 공백을 지우고 1~100자로 쓴다.");
        }
        if (lat == null && lng == null) {
            if (zoom != null) {
                throw new ApiException(ErrorCode.VALIDATION, "zoom: lat, lng와 함께 보낸다.");
            }
            return photon.search(trimmed, null);
        }
        if (lat == null || lng == null) {
            throw new ApiException(ErrorCode.VALIDATION, "lat, lng: 둘 다 보내거나 둘 다 뺀다.");
        }
        Coordinates.check("lat", lat, "lng", lng);
        if (zoom != null && (zoom < MIN_ZOOM || zoom > MAX_ZOOM)) {
            throw new ApiException(ErrorCode.VALIDATION, "zoom: 1~18이다.");
        }
        return photon.search(trimmed, new Bias(lat, lng, zoom == null ? DEFAULT_ZOOM : zoom));
    }

    @GetMapping("/address")
    WorldAddressResponse address(@RequestParam double lat, @RequestParam double lng) {
        Coordinates.check("lat", lat, "lng", lng);
        return photon.address(lat, lng);
    }
}
