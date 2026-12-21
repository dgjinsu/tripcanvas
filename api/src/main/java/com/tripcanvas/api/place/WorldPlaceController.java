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
 * 한글이 든 검색어는 {@code /korean-search}로 받아 Nominatim을 부른다(결정 0096).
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
    private final NominatimClient nominatim;

    WorldPlaceController(PhotonClient photon, NominatimClient nominatim) {
        this.photon = photon;
        this.nominatim = nominatim;
    }

    /** {@code lat}, {@code lng}, {@code zoom}은 선택이다. 있으면 그 자리 가까운 결과를 먼저 준다. */
    @GetMapping("/search")
    WorldSearchResponse search(@RequestParam String query, @RequestParam(required = false) Double lat,
            @RequestParam(required = false) Double lng, @RequestParam(required = false) Integer zoom) {
        return photon.search(checkQuery(query), bias(lat, lng, zoom));
    }

    /**
     * 한국어로 찾는다(결정 0096). 검색어에 한글이 있어야 한다. 화면은 사람이 검색을 누를 때만 부른다.
     * 공개 서버의 정책 때문에 서버 전체에서 1초에 한 번까지만 부르고, 같은 검색은 하루 동안 기억한 결과로 답한다.
     */
    @GetMapping("/korean-search")
    @RateLimited(RateLimitGroup.WORLD_KOREAN_SEARCH)
    WorldSearchResponse koreanSearch(@RequestParam String query, @RequestParam(required = false) Double lat,
            @RequestParam(required = false) Double lng, @RequestParam(required = false) Integer zoom) {
        String checked = checkQuery(query);
        if (!hasHangul(checked)) {
            throw new ApiException(ErrorCode.VALIDATION, "query: 한글이 든 검색어만 받는다. 다른 말은 /search로 찾는다.");
        }
        return nominatim.search(checked, bias(lat, lng, zoom));
    }

    @GetMapping("/address")
    WorldAddressResponse address(@RequestParam double lat, @RequestParam double lng) {
        Coordinates.check("lat", lat, "lng", lng);
        return photon.address(lat, lng);
    }

    /** 한글 음절이나 자모가 하나라도 있으면 참이다. */
    static boolean hasHangul(String text) {
        return text.codePoints().anyMatch(c -> Character.UnicodeScript.of(c) == Character.UnicodeScript.HANGUL);
    }

    private static String checkQuery(String query) {
        String trimmed = query.strip();
        if (trimmed.isEmpty() || trimmed.length() > PlaceController.MAX_QUERY_LENGTH) {
            throw new ApiException(ErrorCode.VALIDATION, "query: 앞뒤 공백을 지우고 1~100자로 쓴다.");
        }
        return trimmed;
    }

    /** 가까운 자리. 좌표가 없으면 {@code null}이다. */
    private static Bias bias(Double lat, Double lng, Integer zoom) {
        if (lat == null && lng == null) {
            if (zoom != null) {
                throw new ApiException(ErrorCode.VALIDATION, "zoom: lat, lng와 함께 보낸다.");
            }
            return null;
        }
        if (lat == null || lng == null) {
            throw new ApiException(ErrorCode.VALIDATION, "lat, lng: 둘 다 보내거나 둘 다 뺀다.");
        }
        Coordinates.check("lat", lat, "lng", lng);
        if (zoom != null && (zoom < MIN_ZOOM || zoom > MAX_ZOOM)) {
            throw new ApiException(ErrorCode.VALIDATION, "zoom: 1~18이다.");
        }
        return new Bias(lat, lng, zoom == null ? DEFAULT_ZOOM : zoom);
    }
}
