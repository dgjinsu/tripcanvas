package com.tripcanvas.api.place;

import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.place.PhotonClient.Body;
import com.tripcanvas.api.place.PhotonClient.Feature;
import com.tripcanvas.api.place.PhotonClient.Geometry;
import com.tripcanvas.api.place.PhotonClient.Properties;
import com.tripcanvas.api.place.PlaceDtos.NearestStationResponse;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.http.HttpClient;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.function.LongSupplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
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
 * 해외 숙소의 가까운 역(결정 0106). 해외 장소 검색과 같은 Photon의 {@code /reverse}로 OpenStreetMap의 철도역을 찾는다.
 *
 * <p>공개 Photon 서버는 "아주 가끔 찾는 정도"까지 쓰라고 한다. 그래서 아래를 지킨다.
 * <ul>
 *   <li>같은 자리(소수 넷째 자리로 반올림한 좌표)는 {@code cache-ttl} 동안 메모리에서 답한다. 고른 역의 이름과 좌표,
 *       또는 "역 없음"만 둔다. DB, 파일, 로그에 두지 않는다.
 *   <li>서버 전체에서 {@code min-interval}에 한 번까지만 부른다({@link CallSpacing}). 차례가 {@code max-wait}보다
 *       늦으면 부르지 않고 503 {@code WORLD_STATION_BUSY}다.
 *   <li>해외 검색과 같은 {@code User-Agent}를 싣는다. 사람과 여행은 담지 않는다.
 * </ul>
 *
 * <p>Photon 주소가 비어 있거나, Photon이 실패하거나, {@code timeout} 안에 답하지 않거나, 약속과 다른 모양으로 답하면
 * 502 {@code WORLD_SEARCH_UNAVAILABLE}이다. 좌표와 응답 본문은 로그에 남기지 않는다.
 */
@Component
class WorldStationClient {

    static final String REVERSE_PATH = PhotonClient.REVERSE_PATH;
    /** 이보다 먼 역은 없는 것으로 본다. 국내와 같다(결정 0023). */
    static final int RADIUS_METERS = 5000;
    /** Photon에 보내는 반경(km). */
    static final int RADIUS_KM = RADIUS_METERS / 1000;
    /** 한 번에 받는 결과 수. 이 가운데 우리가 셈한 거리가 가장 짧은 것을 고른다. */
    static final int LIMIT = 5;
    /** 역으로 보는 OSM 태그. 기차역·지하철역과 작은 역이다. 버스 터미널도 쓰는 {@code public_transport=station}은 뺀다. */
    static final Set<String> STATION_TAGS = Set.of("railway:station", "railway:halt");
    /** 보내는 좌표의 소수 자리. 넷째 자리면 약 11m다. 같은 숙소가 같은 키가 된다. */
    static final int COORDINATE_SCALE = 4;

    private static final Logger log = LoggerFactory.getLogger(WorldStationClient.class);

    private final PhotonProperties photon;
    private final WorldStationProperties properties;
    private final RestClient rest;
    private final CallSpacing spacing;
    private final LongSupplier nanoTime;
    private final long cacheTtlNanos;
    /** 반올림한 좌표 → 고른 역. 가장 오래 안 쓴 것부터 버린다. */
    private final LinkedHashMap<String, Cached> cache;

    @Autowired
    WorldStationClient(PhotonProperties photon, WorldStationProperties properties) {
        this(photon, properties, System::nanoTime);
    }

    WorldStationClient(PhotonProperties photon, WorldStationProperties properties, LongSupplier nanoTime) {
        this.photon = photon;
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
                photon.enabled() ? photon.baseUrl() : "http://localhost");
        uris.setEncodingMode(EncodingMode.TEMPLATE_AND_VALUES);
        this.rest = RestClient.builder()
                .requestFactory(requests)
                .uriBuilderFactory(uris)
                .defaultHeader(HttpHeaders.USER_AGENT, PhotonClient.USER_AGENT)
                .defaultHeader(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE)
                .build();
    }

    /**
     * 좌표에서 가장 가까운 역. 반경 5km 안에 없으면 모든 필드가 {@code null}이다.
     * 거리는 받은 좌표(반올림 전)에서 역까지의 직선 거리이고, 걷는 시간은 국내와 같은 식이다({@link WalkingTime}).
     */
    NearestStationResponse nearestStation(double lat, double lng) {
        if (!photon.enabled()) {
            throw new ApiException(ErrorCode.WORLD_SEARCH_UNAVAILABLE, "해외 장소 검색이 꺼져 있다.");
        }
        double sentLat = round(lat);
        double sentLng = round(lng);
        String key = plain(sentLat) + "," + plain(sentLng);
        Cached known = cached(key);
        Station station;
        if (known != null) {
            station = known.station();
        } else {
            waitTurn();
            station = call(sentLat, sentLng);
            remember(key, station);
        }
        if (station == null) {
            return new NearestStationResponse(null, null, null);
        }
        int distance = (int) Math.round(WalkingTime.straightMeters(lat, lng, station.lat(), station.lng()));
        return new NearestStationResponse(station.name(), distance, WalkingTime.minutes(distance));
    }

    /** 기억한 역을 모두 버린다. 테스트가 서로 섞이지 않게 쓴다. */
    synchronized void forgetCached() {
        cache.clear();
    }

    private void waitTurn() {
        long wait = spacing.reserve();
        if (wait == CallSpacing.REFUSED) {
            throw new ApiException(ErrorCode.WORLD_STATION_BUSY, "가까운 역을 찾을 차례가 많이 밀렸다. 잠시 뒤 다시 부른다.");
        }
        if (wait > 0) {
            try {
                TimeUnit.NANOSECONDS.sleep(wait);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw unavailable();
            }
        }
    }

    /** Photon에 묻고 가장 가까운 역을 고른다. 없으면 {@code null}이다. */
    private Station call(double lat, double lng) {
        try {
            Body body = rest.get()
                    .uri(REVERSE_PATH + "?lat={lat}&lon={lon}&radius={radius}&limit={limit}&lang={lang}"
                                    + "&osm_tag=railway:station&osm_tag=railway:halt",
                            plain(lat), plain(lng), RADIUS_KM, LIMIT, PhotonClient.LANGUAGE)
                    .retrieve()
                    .body(Body.class);
            if (body == null || body.features() == null) {
                throw new MalformedResponse();
            }
            Station nearest = null;
            double nearestMeters = Double.POSITIVE_INFINITY;
            for (Feature feature : body.features().stream().filter(Objects::nonNull).toList()) {
                Station station = toStation(feature);
                if (station == null) {
                    continue;
                }
                double meters = WalkingTime.straightMeters(lat, lng, station.lat(), station.lng());
                if (meters <= RADIUS_METERS && meters < nearestMeters) {
                    nearest = station;
                    nearestMeters = meters;
                }
            }
            return nearest;
        } catch (RestClientResponseException e) {
            // 메시지에 응답 본문이 들어 있다. 상태 코드만 남긴다.
            log.warn("Photon nearest-station 실패: 상태 {}", e.getStatusCode().value());
            throw unavailable();
        } catch (RestClientException | MalformedResponse e) {
            // 시간 초과, 연결 실패, 읽을 수 없는 응답. 메시지에 주소와 좌표가 있을 수 있어 종류만 남긴다.
            log.warn("Photon nearest-station 실패: {}{}", e.getClass().getSimpleName(),
                    e.getCause() == null ? "" : " (" + e.getCause().getClass().getSimpleName() + ")");
            throw unavailable();
        }
    }

    /** 역 하나. 역 태그가 아니거나, 이름이나 좌표가 없으면 {@code null}이다. */
    private static Station toStation(Feature feature) {
        Properties p = feature.properties();
        if (p == null || !STATION_TAGS.contains(p.osmKey() + ":" + p.osmValue())) {
            return null;
        }
        String name = p.name() == null || p.name().isBlank() ? null : p.name().strip();
        Geometry geometry = feature.geometry();
        if (name == null || geometry == null || !"Point".equals(geometry.type())
                || geometry.coordinates() == null || geometry.coordinates().size() < 2) {
            return null;
        }
        Double lng = geometry.coordinates().get(0);
        Double lat = geometry.coordinates().get(1);
        if (lng == null || lat == null || !Double.isFinite(lng) || !Double.isFinite(lat)
                || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
            return null;
        }
        return new Station(name, lat, lng);
    }

    private synchronized Cached cached(String key) {
        Cached known = cache.get(key);
        if (known == null) {
            return null;
        }
        if (nanoTime.getAsLong() - known.expiresAt() >= 0) {
            cache.remove(key);
            return null;
        }
        return known;
    }

    private synchronized void remember(String key, Station station) {
        if (properties.cacheSize() == 0 || cacheTtlNanos <= 0) {
            return;
        }
        cache.put(key, new Cached(station, nanoTime.getAsLong() + cacheTtlNanos));
    }

    private static ApiException unavailable() {
        return new ApiException(ErrorCode.WORLD_SEARCH_UNAVAILABLE, "가까운 역 찾기가 답하지 않는다. 잠시 뒤 다시 부른다.");
    }

    /** 소수 넷째 자리에서 반올림한다. */
    static double round(double value) {
        return BigDecimal.valueOf(value).setScale(COORDINATE_SCALE, RoundingMode.HALF_UP).doubleValue();
    }

    /** 지수 표기({@code 1.0E-5}) 없이 보낸다. */
    private static String plain(double value) {
        return BigDecimal.valueOf(value).stripTrailingZeros().toPlainString();
    }

    /** 고른 역. 이름은 Photon의 {@code name}이다(영어 이름이 있으면 영어). */
    private record Station(String name, double lat, double lng) {
    }

    /** {@code station}이 {@code null}이면 반경 안에 역이 없다는 것을 기억한다. */
    private record Cached(Station station, long expiresAt) {
    }

    /** Photon이 약속과 다른 모양으로 답했다. */
    private static final class MalformedResponse extends RuntimeException {

        MalformedResponse() {
            super(null, null, false, false);
        }
    }
}
