package com.tripcanvas.api.place;

import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.limit.RateLimitGroup;
import com.tripcanvas.api.limit.RateLimited;
import com.tripcanvas.api.place.PlaceDtos.TravelTimeResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 두 자리 사이의 이동 시간(결정 0050). 카카오 길찾기를 대신 부른다.
 *
 * <p>참여자 토큰으로 부른다. 편집과 보기 권한 모두 된다. 토큰의 여행은 보지 않는다.
 * 좌표와 카카오 응답은 저장하거나 캐시하거나 로그에 남기지 않는다(결정 0007).
 */
@RestController
@RateLimited(RateLimitGroup.ROUTES)
class TravelTimeController {

    private final KakaoLocalClient kakao;
    private final RouteCallLimit limit;

    TravelTimeController(KakaoLocalClient kakao, RouteCallLimit limit) {
        this.kakao = kakao;
        this.limit = limit;
    }

    @GetMapping("/api/places/travel-time")
    TravelTimeResponse travelTime(@RequestParam String mode,
            @RequestParam double fromLat, @RequestParam double fromLng,
            @RequestParam double toLat, @RequestParam double toLng) {
        TravelMode travelMode = TravelMode.of(mode)
                .orElseThrow(() -> new ApiException(ErrorCode.VALIDATION, "mode: walk나 transit이다."));
        Coordinates.check("fromLat", fromLat, "fromLng", fromLng);
        Coordinates.check("toLat", toLat, "toLng", toLng);
        if (fromLat == toLat && fromLng == toLng) {
            // 카카오도 같은 자리라고 답한다. 하루 몫을 쓰지 않는다.
            return TravelTimeResponse.samePlace();
        }
        limit.spend(travelMode);
        return switch (travelMode) {
            case WALK -> kakao.walk(fromLat, fromLng, toLat, toLng);
            case TRANSIT -> kakao.transit(fromLat, fromLng, toLat, toLng);
        };
    }
}
