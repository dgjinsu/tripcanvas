package com.tripcanvas.api.place;

import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.limit.RateLimitGroup;
import com.tripcanvas.api.limit.RateLimited;
import com.tripcanvas.api.place.PlaceDtos.WorldPlaceDetailsResponse;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 해외 장소의 영업시간, 전화, 웹사이트(결정 0105). 화면이 핀 카드를 열 때와 Day 동선을 볼 때 부른다.
 *
 * <p>참여자 토큰으로 부른다. 편집과 보기 권한 모두 된다. 토큰의 여행은 보지 않는다. 장소 검색과 같다(결정 0016).
 */
@RestController
class OsmPlaceDetailsController {

    private final OsmPlaceDetails details;

    OsmPlaceDetailsController(OsmPlaceDetails details) {
        this.details = details;
    }

    /** {@code osm}을 되풀이해 보낸다({@code ?osm=node/1&osm=way/2}). 겹친 id는 한 번만 센다. */
    @GetMapping("/api/places/world/details")
    @RateLimited(RateLimitGroup.WORLD_PLACE_DETAILS)
    WorldPlaceDetailsResponse details(@RequestParam("osm") List<String> osm) {
        Set<String> ids = new LinkedHashSet<>();
        for (String id : osm) {
            String trimmed = id == null ? "" : id.strip();
            if (NominatimClient.shortOsmId(trimmed) == null) {
                throw new ApiException(ErrorCode.VALIDATION, "osm: node/123, way/123, relation/123 꼴로 보낸다.");
            }
            ids.add(trimmed);
        }
        if (ids.isEmpty() || ids.size() > NominatimClient.LOOKUP_MAX_IDS) {
            throw new ApiException(ErrorCode.VALIDATION,
                    "osm: 1~" + NominatimClient.LOOKUP_MAX_IDS + "개를 보낸다.");
        }
        return new WorldPlaceDetailsResponse(details.details(List.copyOf(ids)));
    }
}
