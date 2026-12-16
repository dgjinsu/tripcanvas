package com.tripcanvas.api.place;

import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.limit.RateLimitGroup;
import com.tripcanvas.api.limit.RateLimited;
import com.tripcanvas.api.place.PlaceDtos.AddressResponse;
import com.tripcanvas.api.place.PlaceDtos.NearestStationResponse;
import com.tripcanvas.api.place.PlaceDtos.PlaceSearchResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 장소 검색, 좌표로 주소 찾기(결정 0016), 가까운 역 찾기(결정 0023). 카카오 로컬 API를 대신 부른다.
 *
 * <p>참여자 토큰으로 부른다. 편집과 보기 권한 모두 된다. 토큰의 여행은 보지 않는다.
 * 세 요청의 호출 수를 함께 센다. 카카오 하루 한도를 나눠 쓰기 때문이다(결정 0045).
 */
@RestController
@RequestMapping("/api/places")
@RateLimited(RateLimitGroup.PLACES)
class PlaceController {

    static final int MAX_QUERY_LENGTH = 100;
    static final int MAX_PAGE = 3;

    private final KakaoLocalClient kakao;

    PlaceController(KakaoLocalClient kakao) {
        this.kakao = kakao;
    }

    /** {@code lat}과 {@code lng}은 선택이다. 있으면 그 자리에서 가까운 결과를 먼저 준다(결정 0040). */
    @GetMapping("/search")
    PlaceSearchResponse search(@RequestParam String query, @RequestParam(defaultValue = "1") int page,
            @RequestParam(required = false) Double lat, @RequestParam(required = false) Double lng) {
        String trimmed = query.strip();
        if (trimmed.isEmpty() || trimmed.length() > MAX_QUERY_LENGTH) {
            throw new ApiException(ErrorCode.VALIDATION, "query: 앞뒤 공백을 지우고 1~100자로 쓴다.");
        }
        if (page < 1 || page > MAX_PAGE) {
            throw new ApiException(ErrorCode.VALIDATION, "page: 1~3이다.");
        }
        if (lat == null && lng == null) {
            return kakao.searchKeyword(trimmed, page);
        }
        if (lat == null || lng == null) {
            throw new ApiException(ErrorCode.VALIDATION, "lat, lng: 둘 다 보내거나 둘 다 뺀다.");
        }
        checkCoordinate(lat, lng);
        return kakao.searchKeywordNear(trimmed, page, lat, lng);
    }

    @GetMapping("/address")
    AddressResponse address(@RequestParam double lat, @RequestParam double lng) {
        checkCoordinate(lat, lng);
        return kakao.coordToAddress(lat, lng);
    }

    /** 숙소 비교표의 '가까운 역'(F-13). 카카오 카테고리 검색(지하철역)이다. */
    @GetMapping("/nearest-station")
    NearestStationResponse nearestStation(@RequestParam double lat, @RequestParam double lng) {
        checkCoordinate(lat, lng);
        return kakao.nearestStation(lat, lng);
    }

    private static void checkCoordinate(double lat, double lng) {
        if (!within(lat, 90)) {
            throw new ApiException(ErrorCode.VALIDATION, "lat: -90~90 사이의 숫자다.");
        }
        if (!within(lng, 180)) {
            throw new ApiException(ErrorCode.VALIDATION, "lng: -180~180 사이의 숫자다.");
        }
    }

    private static boolean within(double value, double limit) {
        return Double.isFinite(value) && value >= -limit && value <= limit;
    }
}
