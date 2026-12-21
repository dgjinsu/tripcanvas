package com.tripcanvas.api.push;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.List;
import java.util.Locale;

/**
 * 받을 수 있는 푸시 주소(결정 0092). 서버가 사람이 준 주소로 요청을 보내므로 알려진 푸시 서비스만 받는다.
 *
 * <p>호스트 목록은 {@code tripcanvas.push.endpoint-hosts}다. {@code fcm.googleapis.com}처럼 적으면 그 호스트만,
 * {@code *.push.apple.com}처럼 적으면 그 아래 호스트만 맞는다({@code push.apple.com} 자신은 아니다). 대소문자는 가리지 않는다.
 */
final class PushEndpoints {

    /** {@code push_subscription.endpoint}의 길이. */
    static final int MAX_LENGTH = 1000;

    private final List<String> hosts;
    private final boolean requireHttps;

    PushEndpoints(List<String> hosts, boolean requireHttps) {
        this.hosts = hosts.stream().map(host -> host.strip().toLowerCase(Locale.ROOT))
                .filter(host -> !host.isEmpty()).toList();
        this.requireHttps = requireHttps;
    }

    /**
     * 푸시 주소를 읽는다.
     *
     * @return 받을 수 있으면 그 주소, 아니면 {@code null}
     */
    URI parse(String endpoint) {
        if (!isWellFormed(endpoint)) {
            return null;
        }
        URI uri;
        try {
            uri = new URI(endpoint);
        } catch (URISyntaxException e) {
            return null;
        }
        return isAllowed(uri) ? uri : null;
    }

    /** 스킴, 사용자 정보, 호스트를 본다. 보내기 직전에도 다시 본다. 설정이 바뀌었을 수 있다. */
    boolean isAllowed(URI uri) {
        if (!uri.isAbsolute() || uri.isOpaque() || uri.getRawUserInfo() != null || uri.getHost() == null) {
            return false;
        }
        String scheme = uri.getScheme().toLowerCase(Locale.ROOT);
        if (!"https".equals(scheme) && (requireHttps || !"http".equals(scheme))) {
            return false;
        }
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        for (String allowed : hosts) {
            if (allowed.startsWith("*.")) {
                String suffix = allowed.substring(1);
                if (host.endsWith(suffix) && host.length() > suffix.length()) {
                    return true;
                }
            } else if (host.equals(allowed)) {
                return true;
            }
        }
        return false;
    }

    /** 로그에는 호스트만 남긴다. 주소의 나머지는 기기를 알아보는 값이다. */
    static String hostOf(URI uri) {
        return uri.getHost() == null ? "?" : uri.getHost();
    }

    /**
     * 주소의 꼴만 본다. 비어 있지 않고, 1000자 이하이고, 공백 없는 ASCII다. 호스트는 보지 않는다.
     * 한글 같은 글자와 U+0000을 받지 않아 DB 인덱스 크기를 넘거나 DB 오류가 나지 않는다.
     */
    static boolean isWellFormed(String value) {
        if (value == null || value.isEmpty() || value.length() > MAX_LENGTH) {
            return false;
        }
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (c <= 0x20 || c >= 0x7F) {
                return false;
            }
        }
        return true;
    }
}
