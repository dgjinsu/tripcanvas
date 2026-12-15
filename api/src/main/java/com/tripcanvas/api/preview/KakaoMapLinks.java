package com.tripcanvas.api.preview;

import java.net.URI;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * 카카오맵 링크를 알아보고 장소 id를 꺼낸다. 카카오맵 링크는 읽지 않는다(결정 0007).
 *
 * <ul>
 *   <li>{@code kko.to}: 짧은 링크. 읽어야 어디로 가는지 알 수 있으므로 장소 id가 없다.
 *   <li>{@code place.map.kakao.com/{id}}, {@code place.map.kakao.com/m/{id}}: 마지막 경로가 숫자면 장소 id다.
 *   <li>{@code map.kakao.com/?itemId={id}}, {@code map.kakao.com/link/map/{id}}: 숫자면 장소 id다.
 * </ul>
 */
final class KakaoMapLinks {

    private static final Pattern DIGITS = Pattern.compile("\\d{1,20}");
    private static final Pattern LINK_PATH = Pattern.compile("/link/(?:map|to|from|roadview)/(\\d{1,20})/?");

    private KakaoMapLinks() {
    }

    static boolean isKakaoMap(URI uri) {
        String host = host(uri);
        return host.equals("kko.to") || host.equals("map.kakao.com") || host.endsWith(".map.kakao.com");
    }

    /** 링크 안의 카카오 장소 id. 없으면 {@code null}이다. */
    static String placeId(URI uri) {
        String host = host(uri);
        String path = uri.getPath() == null ? "" : uri.getPath();
        if (host.equals("place.map.kakao.com") || host.endsWith(".place.map.kakao.com")) {
            String[] segments = path.split("/");
            for (int i = segments.length - 1; i >= 0; i--) {
                if (!segments[i].isEmpty()) {
                    return DIGITS.matcher(segments[i]).matches() ? segments[i] : null;
                }
            }
            return null;
        }
        if (host.equals("map.kakao.com") || host.endsWith(".map.kakao.com")) {
            String itemId = queryParameter(uri, "itemId");
            if (itemId != null && DIGITS.matcher(itemId).matches()) {
                return itemId;
            }
            var matcher = LINK_PATH.matcher(path);
            return matcher.matches() ? matcher.group(1) : null;
        }
        return null;
    }

    private static String host(URI uri) {
        return uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
    }

    private static String queryParameter(URI uri, String name) {
        String query = uri.getQuery();
        if (query == null) {
            return null;
        }
        for (String pair : query.split("&")) {
            int index = pair.indexOf('=');
            if (index > 0 && pair.substring(0, index).equals(name)) {
                return pair.substring(index + 1);
            }
        }
        return null;
    }
}
