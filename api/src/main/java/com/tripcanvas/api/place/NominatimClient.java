package com.tripcanvas.api.place;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.place.PhotonClient.Bias;
import com.tripcanvas.api.place.PlaceDtos.WorldPlace;
import com.tripcanvas.api.place.PlaceDtos.WorldSearchResponse;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.http.HttpClient;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.TimeUnit;
import java.util.function.LongSupplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.ParameterizedTypeReference;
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
 * 한국어로 찾는 해외 장소 검색(결정 0096). OpenStreetMap 자료를 찾는 Nominatim을 대신 부른다.
 *
 * <p>공개 서버의 이용 정책을 지킨다.
 * <ul>
 *   <li>서버 전체에서 {@code min-interval}(1초)에 한 번까지만 부른다({@link CallSpacing}). 차례가 {@code max-wait}보다
 *       늦으면 부르지 않고 503 {@code WORLD_SEARCH_BUSY}다.
 *   <li>같은 검색은 {@code cache-ttl} 동안 메모리에서 답한다. 옮긴 결과만 둔다. DB, 파일, 로그에 두지 않는다.
 *   <li>우리 이름의 {@code User-Agent}를 싣는다. 운영자가 정하면 연락할 주소({@code email})도 보낸다.
 *   <li>자동 완성에 쓰지 않는다. 화면은 사람이 검색을 누를 때만 부른다.
 * </ul>
 *
 * <p>이름은 한국어 이름이 있으면 그것을 받는다({@code accept-language=ko}). Nominatim이 실패하거나, {@code timeout} 안에
 * 답하지 않거나, 약속과 다른 모양으로 답하면 502 {@code WORLD_SEARCH_UNAVAILABLE}이다. 주소가 비어 있으면 부르지 않고 502다.
 * 검색어와 응답 본문은 로그에 남기지 않는다.
 *
 * <p>해외 장소의 영업시간·전화·웹사이트도 여기서 받는다({@link #extraTags}, 결정 0105). {@code /lookup}을 부르고, 검색과 같은
 * 차례를 나눠 쓴다. 공개 서버의 1초에 한 번은 앱 전체의 한도다. {@code /details}는 정책이 자동으로 받지 못하게 해서 쓰지 않는다.
 */
@Component
class NominatimClient {

    static final String SEARCH_PATH = "/search";
    static final String LOOKUP_PATH = "/lookup";
    /** {@code /lookup}이 한 번에 받는 OSM id 수. 공개 서버의 한도다. */
    static final int LOOKUP_MAX_IDS = 50;
    static final int LIMIT = PhotonClient.LIMIT;
    static final String LANGUAGE = "ko";

    private static final Logger log = LoggerFactory.getLogger(NominatimClient.class);
    private static final ParameterizedTypeReference<List<Result>> RESULTS = new ParameterizedTypeReference<>() {
    };
    private static final ParameterizedTypeReference<List<LookupResult>> LOOKUP_RESULTS =
            new ParameterizedTypeReference<>() {
            };

    private final NominatimProperties properties;
    private final RestClient rest;
    private final CallSpacing spacing;
    private final LongSupplier nanoTime;
    private final long cacheTtlNanos;
    /** 검색어와 앞에 둘 영역 → 옮긴 결과. 가장 오래 안 쓴 것부터 버린다. */
    private final LinkedHashMap<String, Cached> cache;

    @Autowired
    NominatimClient(NominatimProperties properties) {
        this(properties, System::nanoTime);
    }

    NominatimClient(NominatimProperties properties, LongSupplier nanoTime) {
        this.properties = properties;
        this.nanoTime = nanoTime;
        this.spacing = new CallSpacing(properties.minInterval(), properties.maxWait(), nanoTime);
        this.cacheTtlNanos = properties.cacheTtl().toNanos();
        int cacheSize = properties.cacheSize();
        this.cache = new LinkedHashMap<>(16, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, Cached> eldest) {
                return size() > cacheSize;
            }
        };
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
                .defaultHeader(HttpHeaders.USER_AGENT, PhotonClient.USER_AGENT)
                .defaultHeader(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE)
                .build();
    }

    /** 이름으로 찾는다. 앞에 둘 자리({@code near})는 선택이다. 그 둘레 영역 안의 결과를 먼저 준다. */
    WorldSearchResponse search(String query, Bias near) {
        if (!properties.enabled()) {
            throw new ApiException(ErrorCode.WORLD_SEARCH_UNAVAILABLE, "한국어 해외 장소 검색이 꺼져 있다.");
        }
        String sent = tidy(query);
        String viewbox = near == null ? null : viewbox(near);
        String key = sent.toLowerCase(Locale.ROOT) + "\n" + (viewbox == null ? "" : viewbox);
        WorldSearchResponse known = cached(key);
        if (known != null) {
            return known;
        }
        waitTurn(ErrorCode.WORLD_SEARCH_BUSY, unavailable());
        WorldSearchResponse found = call(sent, viewbox);
        remember(key, found);
        return found;
    }

    /** 기억한 결과를 모두 버린다. 테스트가 서로 섞이지 않게 쓴다. */
    synchronized void forgetCached() {
        cache.clear();
    }

    /**
     * OSM id마다 OpenStreetMap 태그 가운데 Nominatim이 따로 두는 것(extratags)을 받는다(결정 0105). 영업시간, 전화, 웹사이트가 여기 있다.
     * id는 {@code node/123} 꼴이고 {@link #LOOKUP_MAX_IDS}개까지다. 찾지 못한 id는 돌려주는 맵에 없다.
     * 검색과 같은 차례를 받는다. 차례가 늦으면 503 {@code PLACE_DETAILS_BUSY}, 실패하면 502 {@code PLACE_DETAILS_UNAVAILABLE}이다.
     */
    Map<String, Map<String, String>> extraTags(List<String> osmIds) {
        if (!properties.enabled()) {
            throw new ApiException(ErrorCode.PLACE_DETAILS_UNAVAILABLE, "해외 장소의 영업시간 받기가 꺼져 있다.");
        }
        if (osmIds.isEmpty()) {
            return Map.of();
        }
        if (osmIds.size() > LOOKUP_MAX_IDS) {
            throw new IllegalArgumentException("osmIds: " + LOOKUP_MAX_IDS + "개까지다.");
        }
        List<String> shortIds = new ArrayList<>();
        for (String osmId : osmIds) {
            String shortId = shortOsmId(osmId);
            if (shortId == null) {
                throw new IllegalArgumentException("osmIds: node/123 꼴이 아니다.");
            }
            shortIds.add(shortId);
        }
        ApiException failed = detailsUnavailable();
        waitTurn(ErrorCode.PLACE_DETAILS_BUSY, failed);
        StringBuilder template = new StringBuilder(
                LOOKUP_PATH + "?osm_ids={ids}&format=jsonv2&extratags=1&addressdetails=0");
        Map<String, Object> values = new LinkedHashMap<>();
        values.put("ids", String.join(",", shortIds));
        String email = blankToNull(properties.email());
        if (email != null) {
            template.append("&email={email}");
            values.put("email", email);
        }
        try {
            List<LookupResult> body = rest.get().uri(template.toString(), values).retrieve().body(LOOKUP_RESULTS);
            if (body == null) {
                throw new MalformedResponse();
            }
            Map<String, Map<String, String>> found = new LinkedHashMap<>();
            for (LookupResult result : body) {
                String osmId = result == null ? null : osmId(result.osmType(), wholeNumber(result.osmId()));
                if (osmId != null && osmIds.contains(osmId)) {
                    found.put(osmId, textTags(result.extratags()));
                }
            }
            return found;
        } catch (RestClientResponseException e) {
            // 메시지에 응답 본문이 들어 있다. 상태 코드만 남긴다.
            log.warn("Nominatim lookup 실패: 상태 {}", e.getStatusCode().value());
            throw failed;
        } catch (RestClientException | MalformedResponse e) {
            log.warn("Nominatim lookup 실패: {}{}", e.getClass().getSimpleName(),
                    e.getCause() == null ? "" : " (" + e.getCause().getClass().getSimpleName() + ")");
            throw failed;
        }
    }

    /** 부를 차례를 받는다. 서버 전체에서 하나로 센다. 차례가 늦으면 {@code busy}, 기다리다 멈추면 {@code failed}를 던진다. */
    private void waitTurn(ErrorCode busy, ApiException failed) {
        long wait = spacing.reserve();
        if (wait == CallSpacing.REFUSED) {
            throw new ApiException(busy, "Nominatim을 부를 차례가 많이 밀렸다. 잠시 뒤 다시 부른다.");
        }
        if (wait > 0) {
            try {
                TimeUnit.NANOSECONDS.sleep(wait);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw failed;
            }
        }
    }

    /** {@code node/123} → {@code N123}. {@code /lookup}의 모양이다. 꼴이 틀리면 {@code null}이다. */
    static String shortOsmId(String osmId) {
        int slash = osmId == null ? -1 : osmId.indexOf('/');
        if (slash < 0) {
            return null;
        }
        String prefix = switch (osmId.substring(0, slash)) {
            case "node" -> "N";
            case "way" -> "W";
            case "relation" -> "R";
            default -> null;
        };
        String number = osmId.substring(slash + 1);
        return prefix == null || !number.matches("[1-9][0-9]{0,17}") ? null : prefix + number;
    }

    /** 글인 태그만 옮긴다. 다른 모양은 버린다. */
    private static Map<String, String> textTags(Map<String, Object> tags) {
        Map<String, String> texts = new LinkedHashMap<>();
        if (tags != null) {
            tags.forEach((key, value) -> {
                if (key != null && value instanceof String text) {
                    texts.put(key, text);
                }
            });
        }
        return texts;
    }

    private static ApiException detailsUnavailable() {
        return new ApiException(ErrorCode.PLACE_DETAILS_UNAVAILABLE, "해외 장소의 영업시간을 받지 못했다. 잠시 뒤 다시 부른다.");
    }

    private WorldSearchResponse call(String query, String viewbox) {
        StringBuilder template = new StringBuilder(
                SEARCH_PATH + "?q={q}&format=jsonv2&limit={limit}&accept-language={lang}&addressdetails=1");
        Map<String, Object> values = new LinkedHashMap<>();
        values.put("q", query);
        values.put("limit", LIMIT);
        values.put("lang", LANGUAGE);
        if (viewbox != null) {
            template.append("&viewbox={viewbox}");
            values.put("viewbox", viewbox);
        }
        String email = blankToNull(properties.email());
        if (email != null) {
            template.append("&email={email}");
            values.put("email", email);
        }
        try {
            List<Result> body = rest.get().uri(template.toString(), values).retrieve().body(RESULTS);
            if (body == null) {
                throw new MalformedResponse();
            }
            List<WorldPlace> places = new ArrayList<>();
            for (Result result : body.stream().filter(Objects::nonNull).toList()) {
                WorldPlace place = toPlace(result);
                if (place != null) {
                    places.add(place);
                }
            }
            return new WorldSearchResponse(List.copyOf(places));
        } catch (RestClientResponseException e) {
            // 메시지에 응답 본문이 들어 있다. 상태 코드만 남긴다.
            log.warn("Nominatim search 실패: 상태 {}", e.getStatusCode().value());
            throw unavailable();
        } catch (RestClientException | MalformedResponse e) {
            // 시간 초과, 연결 실패, 읽을 수 없는 응답. 메시지에 주소와 검색어가 있을 수 있어 종류만 남긴다.
            log.warn("Nominatim search 실패: {}{}", e.getClass().getSimpleName(),
                    e.getCause() == null ? "" : " (" + e.getCause().getClass().getSimpleName() + ")");
            throw unavailable();
        }
    }

    private synchronized WorldSearchResponse cached(String key) {
        Cached known = cache.get(key);
        if (known == null) {
            return null;
        }
        if (nanoTime.getAsLong() - known.expiresAt() >= 0) {
            cache.remove(key);
            return null;
        }
        return known.response();
    }

    private synchronized void remember(String key, WorldSearchResponse response) {
        if (properties.cacheSize() == 0 || cacheTtlNanos <= 0) {
            return;
        }
        cache.put(key, new Cached(response, nanoTime.getAsLong() + cacheTtlNanos));
    }

    private static ApiException unavailable() {
        return new ApiException(ErrorCode.WORLD_SEARCH_UNAVAILABLE, "한국어 해외 장소 검색이 답하지 않는다. 잠시 뒤 다시 부른다.");
    }

    /** 앞뒤 공백을 지우고, 이어진 공백을 하나로 줄이고, 한글을 NFC로 맞춘다. 같은 검색이 같은 키가 된다. */
    static String tidy(String query) {
        return Normalizer.normalize(query, Normalizer.Form.NFC).strip().replaceAll("\\s+", " ");
    }

    /**
     * 앞에 둘 영역. 가운데에서 위아래, 좌우로 {@code 180 / 2^zoom}도씩이다. zoom 10이면 0.18도(약 20km)다.
     * {@code 서경,남위,동경,북위} 순서이고 소수 넷째 자리에서 자른다. 같은 자리면 캐시 키가 같다.
     */
    static String viewbox(Bias near) {
        double half = 180.0 / (1L << near.zoom());
        double west = Math.max(-180, near.lng() - half);
        double east = Math.min(180, near.lng() + half);
        double south = Math.max(-90, near.lat() - half);
        double north = Math.min(90, near.lat() + half);
        return String.join(",", plain(west), plain(south), plain(east), plain(north));
    }

    /** 장소 하나. OSM id나 좌표가 없거나 부를 이름이 없으면 건너뛴다. */
    private static WorldPlace toPlace(Result result) {
        String osmId = osmId(result.osmType(), wholeNumber(result.osmId()));
        Double lat = number(result.lat());
        Double lng = number(result.lon());
        if (osmId == null || lat == null || lng == null || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
            return null;
        }
        Address address = result.address();
        String name = blankToNull(result.name());
        if (name == null && address != null) {
            name = streetLine(address);
        }
        if (name == null) {
            return null;
        }
        String countryCode = address == null ? null : blankToNull(address.countryCode());
        return new WorldPlace(osmId, name, OsmCategories.label(result.category(), result.type()),
                address == null ? null : addressOf(address), lat, lng,
                countryCode == null ? null : countryCode.toUpperCase(Locale.ROOT));
    }

    /** {@code node/123}처럼 openstreetmap.org 주소의 뒷부분과 같은 모양이다. Photon의 것과 같다. */
    static String osmId(String type, Long id) {
        if (id == null || id <= 0 || type == null) {
            return null;
        }
        return switch (type) {
            case "node" -> "node/" + id;
            case "way" -> "way/" + id;
            case "relation" -> "relation/" + id;
            default -> null;
        };
    }

    /** 거리와 번지, 동네, 도시, 주, 나라를 쉼표로 잇는다. 같은 말이 이어지면 한 번만 쓴다. 없으면 {@code null}이다. */
    static String addressOf(Address a) {
        List<String> parts = new ArrayList<>();
        for (String part : new String[] {
                streetLine(a),
                first(a.suburb(), a.cityDistrict(), a.borough(), a.quarter(), a.neighbourhood()),
                first(a.city(), a.town(), a.village(), a.municipality()),
                first(a.state(), a.province()),
                blankToNull(a.country())}) {
            if (part != null && (parts.isEmpty() || !parts.getLast().equals(part))) {
                parts.add(part);
            }
        }
        return parts.isEmpty() ? null : String.join(", ", parts);
    }

    private static String streetLine(Address a) {
        String road = blankToNull(a.road());
        String number = blankToNull(a.houseNumber());
        if (road == null) {
            return null;
        }
        return number == null ? road : road + " " + number;
    }

    private static String first(String... values) {
        for (String value : values) {
            String found = blankToNull(value);
            if (found != null) {
                return found;
            }
        }
        return null;
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }

    /** 숫자나 숫자 글. 공개 서버는 좌표를 글로 준다. 읽지 못하거나 유한하지 않으면 {@code null}이다. */
    private static Double number(Object value) {
        double parsed;
        if (value instanceof Number n) {
            parsed = n.doubleValue();
        } else if (value instanceof String s) {
            try {
                parsed = Double.parseDouble(s.strip());
            } catch (NumberFormatException e) {
                return null;
            }
        } else {
            return null;
        }
        return Double.isFinite(parsed) ? parsed : null;
    }

    private static Long wholeNumber(Object value) {
        if (value instanceof Integer || value instanceof Long) {
            return ((Number) value).longValue();
        }
        if (value instanceof String s) {
            try {
                return Long.parseLong(s.strip());
            } catch (NumberFormatException e) {
                return null;
            }
        }
        return null;
    }

    /** 지수 표기({@code 1.0E-5}) 없이, 소수 넷째 자리까지 보낸다. */
    private static String plain(double value) {
        return BigDecimal.valueOf(value).setScale(4, RoundingMode.HALF_UP).stripTrailingZeros().toPlainString();
    }

    private record Cached(WorldSearchResponse response, long expiresAt) {
    }

    /** jsonv2 결과 하나. 좌표와 OSM id는 숫자나 글로 온다. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    record Result(
            @JsonProperty("osm_type") String osmType,
            @JsonProperty("osm_id") Object osmId,
            Object lat,
            Object lon,
            String category,
            String type,
            String name,
            Address address) {
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    record Address(
            String road,
            @JsonProperty("house_number") String houseNumber,
            String neighbourhood,
            String quarter,
            String suburb,
            @JsonProperty("city_district") String cityDistrict,
            String borough,
            String city,
            String town,
            String village,
            String municipality,
            String state,
            String province,
            String country,
            @JsonProperty("country_code") String countryCode) {
    }

    /** lookup 결과 하나. 태그는 글이 아닌 값이 섞여 와도 읽는다. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    record LookupResult(
            @JsonProperty("osm_type") String osmType,
            @JsonProperty("osm_id") Object osmId,
            Map<String, Object> extratags) {
    }

    /** Nominatim이 약속과 다른 모양으로 답했다. */
    private static final class MalformedResponse extends RuntimeException {

        MalformedResponse() {
            super(null, null, false, false);
        }
    }
}
