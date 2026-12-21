package com.tripcanvas.api.place;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.place.PlaceDtos.WorldAddressResponse;
import com.tripcanvas.api.place.PlaceDtos.WorldPlace;
import com.tripcanvas.api.place.PlaceDtos.WorldSearchResponse;
import java.math.BigDecimal;
import java.net.http.HttpClient;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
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
 * 해외 장소 검색(결정 0087). OpenStreetMap 자료를 찾는 Photon을 대신 부른다.
 *
 * <ul>
 *   <li>키가 없다. 주소({@code tripcanvas.photon.base-url})가 비어 있으면 부르지 않고 502다.
 *   <li>Photon이 실패하거나, {@code timeout} 안에 답하지 않거나, 약속과 다른 모양으로 답하면
 *       502 {@code WORLD_SEARCH_UNAVAILABLE}이다.
 *   <li>검색어와 응답 본문은 로그에 남기지 않는다. 상태 코드나 예외 종류만 남긴다.
 *   <li>이름은 영어 이름이 있으면 그것을 받는다({@code lang=en}). 공용 서버는 한국어 이름을 갖고 있지 않다.
 * </ul>
 */
@Component
class PhotonClient {

    static final String SEARCH_PATH = "/api";
    static final String REVERSE_PATH = "/reverse";
    /** 한 번에 받는 결과 수. Photon에는 쪽이 없다. */
    static final int LIMIT = 15;
    static final String LANGUAGE = "en";
    /** 서버를 나눠 쓰는 다른 사람에게 누가 부르는지 알린다. 사람이나 여행은 담지 않는다. */
    static final String USER_AGENT = "tripcanvas-trip-planner";

    private static final Logger log = LoggerFactory.getLogger(PhotonClient.class);

    private final PhotonProperties properties;
    private final RestClient rest;

    PhotonClient(PhotonProperties properties) {
        this.properties = properties;
        HttpClient http = HttpClient.newBuilder().connectTimeout(properties.timeout()).build();
        JdkClientHttpRequestFactory requests = new JdkClientHttpRequestFactory(http);
        requests.setReadTimeout(properties.timeout());
        DefaultUriBuilderFactory uris = new DefaultUriBuilderFactory(
                properties.enabled() ? properties.baseUrl() : "http://localhost");
        // 검색어의 &, +, = 가 다른 파라미터로 새지 않게 값을 모두 인코딩한다.
        uris.setEncodingMode(EncodingMode.TEMPLATE_AND_VALUES);
        this.rest = RestClient.builder()
                .requestFactory(requests)
                .uriBuilderFactory(uris)
                .defaultHeader(HttpHeaders.USER_AGENT, USER_AGENT)
                .defaultHeader(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE)
                .build();
    }

    /** 이름으로 찾는다. 가까울수록 앞에 둘 자리({@code near})는 선택이다. */
    WorldSearchResponse search(String query, Bias near) {
        return call("search", () -> {
            Body body = near == null
                    ? rest.get().uri(SEARCH_PATH + "?q={q}&limit={limit}&lang={lang}", query, LIMIT, LANGUAGE)
                            .retrieve().body(Body.class)
                    : rest.get().uri(SEARCH_PATH + "?q={q}&limit={limit}&lang={lang}&lat={lat}&lon={lon}&zoom={zoom}",
                                    query, LIMIT, LANGUAGE, plain(near.lat()), plain(near.lng()), near.zoom())
                            .retrieve().body(Body.class);
            List<WorldPlace> places = new ArrayList<>();
            for (Feature feature : features(body)) {
                WorldPlace place = toPlace(feature);
                if (place != null) {
                    places.add(place);
                }
            }
            return new WorldSearchResponse(places);
        });
    }

    /** 좌표의 주소. 주소가 없는 좌표(바다 등)면 {@code null}이다. */
    WorldAddressResponse address(double lat, double lng) {
        return call("reverse", () -> {
            Body body = rest.get()
                    .uri(REVERSE_PATH + "?lat={lat}&lon={lon}&lang={lang}&limit=1", plain(lat), plain(lng), LANGUAGE)
                    .retrieve()
                    .body(Body.class);
            List<Feature> found = features(body);
            if (found.isEmpty()) {
                return new WorldAddressResponse(null);
            }
            Properties first = found.getFirst().properties();
            String address = first == null ? null : addressOf(first);
            return new WorldAddressResponse(address != null ? address
                    : first == null ? null : blankToNull(first.name()));
        });
    }

    /** 가까울수록 앞에 둘 자리. {@code zoom}이 클수록 그 자리 가까이만 앞에 둔다. */
    record Bias(double lat, double lng, int zoom) {
    }

    private <T> T call(String operation, Supplier<T> request) {
        if (!properties.enabled()) {
            throw new ApiException(ErrorCode.WORLD_SEARCH_UNAVAILABLE, "해외 장소 검색이 꺼져 있다.");
        }
        try {
            return request.get();
        } catch (RestClientResponseException e) {
            // 메시지에 응답 본문이 들어 있다. 상태 코드만 남긴다.
            log.warn("Photon {} 실패: 상태 {}", operation, e.getStatusCode().value());
            throw unavailable();
        } catch (RestClientException | MalformedResponse e) {
            // 시간 초과, 연결 실패, 읽을 수 없는 응답. 메시지에 주소와 검색어가 있을 수 있어 종류만 남긴다.
            log.warn("Photon {} 실패: {}{}", operation, e.getClass().getSimpleName(),
                    e.getCause() == null ? "" : " (" + e.getCause().getClass().getSimpleName() + ")");
            throw unavailable();
        }
    }

    private static ApiException unavailable() {
        return new ApiException(ErrorCode.WORLD_SEARCH_UNAVAILABLE, "해외 장소 검색이 답하지 않는다. 잠시 뒤 다시 부른다.");
    }

    private static List<Feature> features(Body body) {
        if (body == null || body.features() == null) {
            throw new MalformedResponse();
        }
        return body.features().stream().filter(Objects::nonNull).toList();
    }

    /** 장소 하나. OSM id나 좌표가 없거나 부를 이름이 없으면 건너뛴다. */
    private static WorldPlace toPlace(Feature feature) {
        Properties p = feature.properties();
        if (p == null) {
            return null;
        }
        String osmId = osmId(p.osmType(), p.osmId());
        double[] point = point(feature.geometry());
        String name = blankToNull(p.name());
        if (name == null) {
            name = streetLine(p);
        }
        if (osmId == null || point == null || name == null) {
            return null;
        }
        return new WorldPlace(osmId, name, OsmCategories.label(p.osmKey(), p.osmValue()), addressOf(p),
                point[1], point[0], blankToNull(p.countryCode()));
    }

    /** {@code node/123}처럼 openstreetmap.org 주소의 뒷부분과 같은 모양이다. */
    static String osmId(String type, Long id) {
        if (id == null || id <= 0 || type == null) {
            return null;
        }
        return switch (type) {
            case "N" -> "node/" + id;
            case "W" -> "way/" + id;
            case "R" -> "relation/" + id;
            default -> null;
        };
    }

    private static double[] point(Geometry geometry) {
        if (geometry == null || !"Point".equals(geometry.type()) || geometry.coordinates() == null
                || geometry.coordinates().size() < 2) {
            return null;
        }
        Double lng = geometry.coordinates().get(0);
        Double lat = geometry.coordinates().get(1);
        if (lng == null || lat == null || !Double.isFinite(lng) || !Double.isFinite(lat)
                || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
            return null;
        }
        return new double[] {lng, lat};
    }

    /** 거리와 번지, 동네, 도시, 주, 나라를 쉼표로 잇는다. 같은 말이 이어지면 한 번만 쓴다. 없으면 {@code null}이다. */
    static String addressOf(Properties p) {
        List<String> parts = new ArrayList<>();
        for (String part : new String[] {streetLine(p), blankToNull(p.district()), blankToNull(p.city()),
                blankToNull(p.state()), blankToNull(p.country())}) {
            if (part != null && (parts.isEmpty() || !parts.getLast().equals(part))) {
                parts.add(part);
            }
        }
        return parts.isEmpty() ? null : String.join(", ", parts);
    }

    private static String streetLine(Properties p) {
        String street = blankToNull(p.street());
        String number = blankToNull(p.houseNumber());
        if (street == null) {
            return null;
        }
        return number == null ? street : street + " " + number;
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }

    /** 지수 표기({@code 1.0E-5}) 없이 보낸다. */
    private static String plain(double value) {
        return BigDecimal.valueOf(value).stripTrailingZeros().toPlainString();
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Body(List<Feature> features) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Feature(Geometry geometry, Properties properties) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Geometry(String type, List<Double> coordinates) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Properties(
            @JsonProperty("osm_type") String osmType,
            @JsonProperty("osm_id") Long osmId,
            @JsonProperty("osm_key") String osmKey,
            @JsonProperty("osm_value") String osmValue,
            String name,
            @JsonProperty("housenumber") String houseNumber,
            String street,
            String district,
            String city,
            String state,
            String country,
            @JsonProperty("countrycode") String countryCode) {
    }

    /** Photon이 약속과 다른 모양으로 답했다. */
    private static final class MalformedResponse extends RuntimeException {

        MalformedResponse() {
            super(null, null, false, false);
        }
    }
}
