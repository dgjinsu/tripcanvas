package com.tripcanvas.api.place;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.place.PlaceDtos.AddressResponse;
import com.tripcanvas.api.place.PlaceDtos.NearestStationResponse;
import com.tripcanvas.api.place.PlaceDtos.Place;
import com.tripcanvas.api.place.PlaceDtos.PlaceSearchResponse;
import com.tripcanvas.api.place.PlaceDtos.TravelTimeResponse;
import java.math.BigDecimal;
import java.net.http.HttpClient;
import java.util.Comparator;
import java.util.List;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.util.DefaultUriBuilderFactory;
import org.springframework.web.util.DefaultUriBuilderFactory.EncodingMode;

/**
 * 카카오 로컬 API와 길찾기를 대신 부른다(결정 0007, 0016, 0050). 주소와 키가 같다.
 *
 * <ul>
 *   <li>응답을 캐시하거나 저장하지 않는다. 부를 때마다 카카오에 묻는다.
 *   <li>카카오가 실패하거나, {@code timeout} 안에 답하지 않거나, 한도를 넘었거나, 약속과 다른 모양으로 답하면
 *       502 {@code KAKAO_UNAVAILABLE}이다.
 *   <li>카카오 응답 본문과 REST 키는 로그와 오류 메시지에 담지 않는다. 로그에는 상태 코드나 예외 종류만 남긴다.
 * </ul>
 */
@Component
class KakaoLocalClient {

    static final int PAGE_SIZE = 15;
    static final String KEYWORD_PATH = "/v2/local/search/keyword.json";
    private static final String KEYWORD_PARAMS = "?query={query}&page={page}&size={size}&sort={sort}";
    static final String COORD_TO_ADDRESS_PATH = "/v2/local/geo/coord2address.json";
    static final String CATEGORY_PATH = "/v2/local/search/category.json";
    /** 카카오 카테고리 그룹 코드: 지하철역. */
    static final String SUBWAY_STATION = "SW8";
    /** 가까운 역을 찾는 반경(m). 이 안에 역이 없으면 역이 없다고 답한다(결정 0023). */
    static final int STATION_RADIUS_METERS = 5000;

    static final String WALK_PATH = "/v2/routing/walk";
    static final String TRANSIT_PATH = "/v2/routing/publictraffic";
    private static final String ROUTE_PARAMS =
            "?start_x={startX}&start_y={startY}&end_x={endX}&end_y={endY}";

    private static final Logger log = LoggerFactory.getLogger(KakaoLocalClient.class);

    private final RestClient rest;

    KakaoLocalClient(KakaoLocalProperties properties) {
        HttpClient http = HttpClient.newBuilder().connectTimeout(properties.timeout()).build();
        JdkClientHttpRequestFactory requests = new JdkClientHttpRequestFactory(http);
        requests.setReadTimeout(properties.timeout());
        // URI 변수 값을 엄격하게 인코딩한다. 검색어의 &, +, = 가 다른 파라미터로 새지 않는다.
        DefaultUriBuilderFactory uris = new DefaultUriBuilderFactory(properties.baseUrl());
        uris.setEncodingMode(EncodingMode.TEMPLATE_AND_VALUES);
        this.rest = RestClient.builder()
                .requestFactory(requests)
                .uriBuilderFactory(uris)
                .defaultHeader(HttpHeaders.AUTHORIZATION, "KakaoAK " + properties.restApiKey())
                .defaultHeader(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE)
                .build();
    }

    /** 키워드로 장소를 찾는다. 한 쪽에 15개, 정확도 순이다. */
    PlaceSearchResponse searchKeyword(String query, int page) {
        return searchKeyword(KEYWORD_PATH + KEYWORD_PARAMS, query, page, PAGE_SIZE, "accuracy");
    }

    /**
     * 중심 좌표에서 가까운 장소를 먼저 찾는다(결정 0040).
     *
     * <p>{@code radius}를 보내지 않는다. 보내면 반경 밖의 장소가 아예 빠진다. {@code sort}도 정확도 순 그대로다.
     * 거리 순이면 이름이 덜 맞는 가까운 가게가 앞에 온다.
     */
    PlaceSearchResponse searchKeywordNear(String query, int page, double lat, double lng) {
        return searchKeyword(KEYWORD_PATH + KEYWORD_PARAMS + "&x={x}&y={y}",
                query, page, PAGE_SIZE, "accuracy", plain(lng), plain(lat));
    }

    private PlaceSearchResponse searchKeyword(String uri, Object... params) {
        return call("keyword", () -> {
            KeywordBody body = rest.get().uri(uri, params).retrieve().body(KeywordBody.class);
            if (body == null) {
                throw new MalformedResponse();
            }
            List<Place> places = body.documents() == null ? List.of()
                    : body.documents().stream().map(KakaoLocalClient::toPlace).toList();
            boolean isEnd = body.meta() == null || body.meta().isEnd();
            return new PlaceSearchResponse(places, isEnd);
        });
    }

    /** 좌표의 지번 주소와 도로명 주소를 찾는다. 바다처럼 주소가 없으면 둘 다 {@code null}이다. */
    AddressResponse coordToAddress(double lat, double lng) {
        return call("coord2address", () -> {
            AddressBody body = rest.get()
                    .uri(COORD_TO_ADDRESS_PATH + "?x={x}&y={y}", plain(lng), plain(lat))
                    .retrieve()
                    .body(AddressBody.class);
            if (body == null) {
                throw new MalformedResponse();
            }
            if (body.documents() == null || body.documents().isEmpty()) {
                return new AddressResponse(null, null);
            }
            AddressDocument first = body.documents().getFirst();
            return new AddressResponse(addressName(first.address()), addressName(first.roadAddress()));
        });
    }

    /**
     * 좌표에서 가장 가까운 지하철역(결정 0023). 반경 5km 안에 없으면 모든 필드가 {@code null}이다.
     *
     * <p>거리는 카카오가 주는 중심 좌표와의 직선 거리다. 없으면 두 좌표로 계산한다.
     */
    NearestStationResponse nearestStation(double lat, double lng) {
        return call("category", () -> {
            KeywordBody body = rest.get()
                    .uri(CATEGORY_PATH + "?category_group_code={code}&x={x}&y={y}&radius={radius}&sort={sort}&size={size}",
                            SUBWAY_STATION, plain(lng), plain(lat), STATION_RADIUS_METERS, "distance", 1)
                    .retrieve()
                    .body(KeywordBody.class);
            if (body == null) {
                throw new MalformedResponse();
            }
            if (body.documents() == null || body.documents().isEmpty()) {
                return new NearestStationResponse(null, null, null);
            }
            KeywordDocument station = body.documents().getFirst();
            String name = blankToNull(station.placeName());
            if (name == null) {
                throw new MalformedResponse();
            }
            int distance = distance(station, lat, lng);
            return new NearestStationResponse(name, distance, WalkingTime.minutes(distance));
        });
    }

    /** 걸어가는 길(결정 0050). 부르기 전에 {@link RouteCallLimit#spend}로 하루 몫을 쓴다. */
    TravelTimeResponse walk(double fromLat, double fromLng, double toLat, double toLng) {
        return call("walk", () -> {
            WalkBody body = route(WALK_PATH, WalkBody.class, fromLat, fromLng, toLat, toLng);
            if (body == null) {
                throw new MalformedResponse();
            }
            return switch (body.status()) {
                case "OK" -> {
                    if (body.route() == null) {
                        throw new MalformedResponse();
                    }
                    RouteSummary summary = checked(body.route().properties());
                    yield TravelTimeResponse.ok(summary.totalTime(), summary.totalDistance(), null);
                }
                case "SAME_POINT" -> TravelTimeResponse.samePlace();
                case "START_LINK_NOT_FOUND", "END_LINK_NOT_FOUND", "TOO_MANY_SEARCH_LINK", "TOO_FAR_AWAY",
                        "ROUTE_RESULT_NOT_FOUND" -> TravelTimeResponse.noRoute();
                case null, default -> throw new MalformedResponse();
            };
        });
    }

    /**
     * 대중교통으로 가는 길 가운데 가장 빠른 것(결정 0050). 걸리는 시간이 같으면 덜 갈아타는 것이다.
     * 부르기 전에 {@link RouteCallLimit#spend}로 하루 몫을 쓴다.
     */
    TravelTimeResponse transit(double fromLat, double fromLng, double toLat, double toLng) {
        return call("publictraffic", () -> {
            TransitBody body = route(TRANSIT_PATH, TransitBody.class, fromLat, fromLng, toLat, toLng);
            if (body == null) {
                throw new MalformedResponse();
            }
            return switch (body.status()) {
                case "OK" -> {
                    if (body.routes() == null) {
                        throw new MalformedResponse();
                    }
                    RouteSummary fastest = body.routes().stream()
                            .map(candidate -> checkedTransit(candidate.properties()))
                            .min(Comparator.comparing(RouteSummary::totalTime)
                                    .thenComparing(RouteSummary::transfers))
                            .orElseThrow(MalformedResponse::new);
                    yield TravelTimeResponse.ok(
                            fastest.totalTime(), fastest.totalDistance(), fastest.transfers());
                }
                case "EQUAL_POINTS" -> TravelTimeResponse.samePlace();
                // 국내 밖의 좌표도 여기로 온다. 근처에 정류장이 없다(ENDNODES_NULL).
                case "STARTNODES_NULL", "ENDNODES_NULL", "INVALID_REQUEST", "NO_RESULTS" ->
                        TravelTimeResponse.noRoute();
                case null, default -> throw new MalformedResponse();
            };
        });
    }

    private <T> T route(String path, Class<T> type, double fromLat, double fromLng, double toLat, double toLng) {
        return rest.get()
                .uri(path + ROUTE_PARAMS, plain(fromLng), plain(fromLat), plain(toLng), plain(toLat))
                .retrieve()
                .body(type);
    }

    private static RouteSummary checked(RouteSummary summary) {
        if (summary == null || summary.totalTime() == null || summary.totalTime() < 0
                || summary.totalDistance() == null || summary.totalDistance() < 0) {
            throw new MalformedResponse();
        }
        return summary;
    }

    private static RouteSummary checkedTransit(RouteSummary summary) {
        if (checked(summary).transfers() == null || summary.transfers() < 0) {
            throw new MalformedResponse();
        }
        return summary;
    }

    private static int distance(KeywordDocument station, double lat, double lng) {
        String given = blankToNull(station.distance());
        if (given != null) {
            try {
                int meters = Integer.parseInt(given.strip());
                if (meters >= 0) {
                    return meters;
                }
            } catch (NumberFormatException e) {
                // 아래에서 좌표로 계산한다.
            }
        }
        return (int) Math.round(WalkingTime.straightMeters(lat, lng, coordinate(station.y()), coordinate(station.x())));
    }

    private static <T> T call(String operation, Supplier<T> request) {
        try {
            return request.get();
        } catch (RestClientResponseException e) {
            // 메시지에 응답 본문이 들어 있다. 상태 코드만 남긴다.
            log.warn("카카오 로컬 API {} 실패: 상태 {}", operation, e.getStatusCode().value());
            throw unavailable();
        } catch (RestClientException | MalformedResponse e) {
            // 시간 초과, 연결 실패, 읽을 수 없는 응답. 메시지에 주소와 본문 조각이 있을 수 있어 종류만 남긴다.
            log.warn("카카오 로컬 API {} 실패: {}{}", operation, e.getClass().getSimpleName(),
                    e.getCause() == null ? "" : " (" + e.getCause().getClass().getSimpleName() + ")");
            throw unavailable();
        }
    }

    private static ApiException unavailable() {
        return new ApiException(ErrorCode.KAKAO_UNAVAILABLE, "카카오 API가 답하지 않는다. 잠시 뒤 다시 부른다.");
    }

    private static Place toPlace(KeywordDocument document) {
        String placeId = blankToNull(document.id());
        if (placeId == null) {
            throw new MalformedResponse();
        }
        return new Place(
                placeId,
                blankToNull(document.placeName()),
                blankToNull(document.categoryName()),
                blankToNull(document.addressName()),
                blankToNull(document.roadAddressName()),
                blankToNull(document.phone()),
                coordinate(document.y()),
                coordinate(document.x()),
                blankToNull(document.placeUrl()));
    }

    private static double coordinate(String value) {
        try {
            double parsed = Double.parseDouble(value);
            if (Double.isFinite(parsed)) {
                return parsed;
            }
        } catch (NullPointerException | NumberFormatException e) {
            // 아래에서 던진다.
        }
        throw new MalformedResponse();
    }

    private static String addressName(Named named) {
        return named == null ? null : blankToNull(named.addressName());
    }

    static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value;
    }

    /** 카카오에는 지수 표기({@code 1.0E-5}) 없이 보낸다. */
    private static String plain(double value) {
        return BigDecimal.valueOf(value).stripTrailingZeros().toPlainString();
    }

    /** 카카오가 약속과 다른 모양으로 답했다. */
    private static final class MalformedResponse extends RuntimeException {

        MalformedResponse() {
            super(null, null, false, false);
        }
    }

    // --- 카카오 응답 모양. 쓰는 필드만 읽는다. 키워드 검색과 카테고리 검색은 모양이 같다. ---

    @JsonIgnoreProperties(ignoreUnknown = true)
    record KeywordBody(KeywordMeta meta, List<KeywordDocument> documents) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record KeywordMeta(@JsonProperty("is_end") boolean isEnd) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record KeywordDocument(
            String id,
            @JsonProperty("place_name") String placeName,
            @JsonProperty("category_name") String categoryName,
            @JsonProperty("address_name") String addressName,
            @JsonProperty("road_address_name") String roadAddressName,
            String phone,
            String x,
            String y,
            @JsonProperty("place_url") String placeUrl,
            // 요청에 좌표를 넣었을 때만 온다. 미터 단위 문자열이다. 가까운 역 찾기가 쓴다.
            String distance) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record AddressBody(List<AddressDocument> documents) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record AddressDocument(@JsonProperty("road_address") Named roadAddress, Named address) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Named(@JsonProperty("address_name") String addressName) {
    }

    // 길찾기. 경로 모양(geometry)과 요금은 읽지 않는다.

    @JsonIgnoreProperties(ignoreUnknown = true)
    record WalkBody(String status, Route route) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record TransitBody(String status, List<Route> routes) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Route(RouteSummary properties) {
    }

    /** {@code totalTime}은 초, {@code totalDistance}는 미터다. {@code transfers}는 대중교통에만 온다. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    record RouteSummary(Integer totalTime, Integer totalDistance, Integer transfers) {
    }
}
