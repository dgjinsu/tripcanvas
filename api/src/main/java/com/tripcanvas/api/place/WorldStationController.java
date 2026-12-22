package com.tripcanvas.api.place;

import com.tripcanvas.api.limit.RateLimitGroup;
import com.tripcanvas.api.limit.RateLimited;
import com.tripcanvas.api.place.PlaceDtos.NearestStationResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 해외 숙소 비교표의 '가까운 역'(F-13, 결정 0106). Photon으로 OpenStreetMap의 철도역을 찾는다.
 * 응답 모양은 국내의 {@code /api/places/nearest-station}과 같다.
 *
 * <p>참여자 토큰으로 부른다. 편집과 보기 권한 모두 된다. 토큰의 여행은 보지 않는다.
 * 해외 장소 검색과 따로 센다. 숙소 비교를 열 때 숙소 수만큼 저절로 부르기 때문이다.
 */
@RestController
@RequestMapping("/api/places/world")
@RateLimited(RateLimitGroup.WORLD_STATION)
class WorldStationController {

    private final WorldStationClient stations;

    WorldStationController(WorldStationClient stations) {
        this.stations = stations;
    }

    @GetMapping("/nearest-station")
    NearestStationResponse nearestStation(@RequestParam double lat, @RequestParam double lng) {
        Coordinates.check("lat", lat, "lng", lng);
        return stations.nearestStation(lat, lng);
    }
}
