package com.tripcanvas.api.place;

import com.tripcanvas.api.place.PlaceDtos.WorldPlaceDetails;
import java.net.URI;
import java.net.URISyntaxException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.LongSupplier;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * 해외 장소의 영업시간, 전화, 웹사이트(결정 0105). OpenStreetMap 태그를 Nominatim에서 받아 옮긴다.
 *
 * <p>받은 값은 OSM id마다 {@code cache-ttl} 동안 메모리에 둔다. 공개 서버 정책이 캐시를 권하고, OSM 자료는 출처를 적으면
 * 둘 수 있다(ODbL). OpenStreetMap에 없는 장소도 빈 값으로 둔다. 같은 장소를 다시 묻지 않는다. 실패는 두지 않는다.
 * DB, 파일, 로그에는 두지 않는다. 누가 물었는지, 어느 여행인지도 두지 않는다.
 *
 * <p>기억하지 않은 id만 한 번에 묶어 부른다. 그래서 한 요청이 Nominatim을 많아야 한 번 부른다.
 */
@Component
class OsmPlaceDetails {

    /** OpenStreetMap 태그 값의 최대 길이. 더 길면 틀린 값으로 보고 버린다. */
    static final int MAX_TAG_LENGTH = 255;

    private final NominatimClient nominatim;
    private final LongSupplier nanoTime;
    private final long cacheTtlNanos;
    private final int cacheSize;
    /** OSM id → 옮긴 값. 가장 오래 안 쓴 것부터 버린다. */
    private final LinkedHashMap<String, Cached> cache;

    @Autowired
    OsmPlaceDetails(NominatimClient nominatim, OsmPlaceDetailsProperties properties) {
        this(nominatim, properties, System::nanoTime);
    }

    OsmPlaceDetails(NominatimClient nominatim, OsmPlaceDetailsProperties properties, LongSupplier nanoTime) {
        this.nominatim = nominatim;
        this.nanoTime = nanoTime;
        this.cacheTtlNanos = properties.cacheTtl().toNanos();
        this.cacheSize = properties.cacheSize();
        this.cache = new LinkedHashMap<>(16, 0.75f, true) {
            @Override
            protected boolean removeEldestEntry(Map.Entry<String, Cached> eldest) {
                return size() > cacheSize;
            }
        };
    }

    /**
     * id마다 값을 받는다. id는 {@code node/123} 꼴이고 겹치지 않으며 {@link NominatimClient#LOOKUP_MAX_IDS}개까지다.
     * 돌려주는 목록은 받은 id의 차례다.
     */
    List<WorldPlaceDetails> details(List<String> osmIds) {
        Map<String, WorldPlaceDetails> known = new LinkedHashMap<>();
        List<String> missing = new ArrayList<>();
        for (String osmId : osmIds) {
            WorldPlaceDetails cached = cached(osmId);
            if (cached == null) {
                missing.add(osmId);
            } else {
                known.put(osmId, cached);
            }
        }
        if (!missing.isEmpty()) {
            Map<String, Map<String, String>> tags = nominatim.extraTags(missing);
            for (String osmId : missing) {
                WorldPlaceDetails found = fromTags(osmId, tags.getOrDefault(osmId, Map.of()));
                remember(osmId, found);
                known.put(osmId, found);
            }
        }
        return osmIds.stream().map(known::get).toList();
    }

    /** 기억한 값을 모두 버린다. 테스트가 서로 섞이지 않게 쓴다. */
    synchronized void forgetCached() {
        cache.clear();
    }

    /** 태그에서 세 값을 고른다. 없거나 틀린 값은 {@code null}이다. */
    static WorldPlaceDetails fromTags(String osmId, Map<String, String> tags) {
        return new WorldPlaceDetails(osmId,
                text(tags.get("opening_hours")),
                first(text(tags.get("phone")), text(tags.get("contact:phone"))),
                first(website(tags.get("website")), website(tags.get("contact:website"))));
    }

    /**
     * 웹사이트 태그를 http(s) 주소로 바꾼다. 스킴 없이 {@code example.com}처럼 적은 곳이 많아 https를 붙인다.
     * 다른 스킴({@code javascript:}, {@code ftp:})이나 호스트가 없는 값은 {@code null}이다.
     */
    static String website(String value) {
        String trimmed = text(value);
        if (trimmed == null || trimmed.chars().anyMatch(Character::isWhitespace)) {
            return null;
        }
        String lower = trimmed.toLowerCase(Locale.ROOT);
        boolean hasScheme = lower.matches("^[a-z][a-z0-9+.-]*:.*");
        String candidate = hasScheme ? trimmed : "https://" + trimmed;
        if (hasScheme && !lower.startsWith("http://") && !lower.startsWith("https://")) {
            return null;
        }
        try {
            URI uri = new URI(candidate);
            String host = uri.getHost();
            if (host == null || !host.contains(".") || uri.getRawUserInfo() != null) {
                return null;
            }
            return candidate;
        } catch (URISyntaxException e) {
            return null;
        }
    }

    private static String text(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.strip();
        return trimmed.isEmpty() || trimmed.length() > MAX_TAG_LENGTH ? null : trimmed;
    }

    private static String first(String a, String b) {
        return a != null ? a : b;
    }

    private synchronized WorldPlaceDetails cached(String osmId) {
        Cached known = cache.get(osmId);
        if (known == null) {
            return null;
        }
        if (nanoTime.getAsLong() - known.expiresAt() >= 0) {
            cache.remove(osmId);
            return null;
        }
        return known.details();
    }

    private synchronized void remember(String osmId, WorldPlaceDetails details) {
        if (cacheSize == 0 || cacheTtlNanos <= 0) {
            return;
        }
        cache.put(osmId, new Cached(details, nanoTime.getAsLong() + cacheTtlNanos));
    }

    private record Cached(WorldPlaceDetails details, long expiresAt) {
    }
}
