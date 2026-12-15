package com.tripcanvas.api.preview;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Locale;

/**
 * 링크를 읽을 주소이자 캐시 키로 다듬는다.
 *
 * <p>http·https만 받는다. 스킴과 호스트를 소문자로, 기본 포트를 빼고, 조각(#)을 떼고, 한글 같은 글자는 퍼센트 인코딩한다.
 * 사용자 정보({@code user@host})가 있거나, 호스트가 없거나, 2000자를 넘으면 받지 않는다.
 */
final class LinkUrls {

    static final int MAX_LENGTH = 2000;

    private LinkUrls() {
    }

    /** 읽을 수 없는 링크면 {@code null}이다. */
    static URI parse(String text) {
        try {
            return normalize(new URI(text));
        } catch (URISyntaxException e) {
            return null;
        }
    }

    static URI normalize(URI uri) {
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (!scheme.equals("http") && !scheme.equals("https")) {
            return null;
        }
        if (uri.getHost() == null || uri.getHost().isEmpty() || uri.getRawUserInfo() != null) {
            return null;
        }
        URI ascii;
        try {
            ascii = new URI(uri.toASCIIString());
        } catch (URISyntaxException e) {
            return null;
        }
        StringBuilder result = new StringBuilder(scheme).append("://")
                .append(ascii.getHost().toLowerCase(Locale.ROOT));
        int port = ascii.getPort();
        boolean defaultPort = port == -1 || scheme.equals("http") && port == 80 || scheme.equals("https") && port == 443;
        if (!defaultPort) {
            result.append(':').append(port);
        }
        String path = ascii.getRawPath();
        result.append(path == null || path.isEmpty() ? "/" : path);
        if (ascii.getRawQuery() != null) {
            result.append('?').append(ascii.getRawQuery());
        }
        if (result.length() > MAX_LENGTH) {
            return null;
        }
        try {
            return new URI(result.toString());
        } catch (URISyntaxException e) {
            return null;
        }
    }
}
