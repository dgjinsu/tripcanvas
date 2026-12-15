package com.tripcanvas.api.preview;

import java.util.Locale;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;

/**
 * 받은 HTML에서 제목·설명·대표 사진을 읽는다.
 *
 * <p>Open Graph({@code og:title}, {@code og:description}, {@code og:image})를 먼저 보고, 없으면 트위터 카드,
 * 그다음 {@code <title>}과 {@code <meta name="description">}을 본다. 공백을 하나로 줄이고 길이를 자른다.
 * 사진 주소는 페이지 주소 기준의 절대 주소로 바꾸고, http·https가 아니거나 너무 길면 버린다.
 */
final class OpenGraph {

    static final int MAX_TITLE = 200;
    static final int MAX_DESCRIPTION = 300;
    static final int MAX_IMAGE_URL = 2000;

    private OpenGraph() {
    }

    /** 읽은 미리보기. 셋 다 비어 있을 수 있다. */
    record Page(String title, String description, String imageUrl) {
    }

    /** {@code document}의 base URI는 마지막으로 받은 페이지 주소여야 한다. 상대 사진 주소를 그것으로 푼다. */
    static Page read(Document document) {
        String title = firstText(document, MAX_TITLE, "og:title", "twitter:title");
        if (title == null) {
            title = clean(document.title(), MAX_TITLE);
        }
        String description = firstText(document, MAX_DESCRIPTION, "og:description", "twitter:description",
                "description");
        String imageUrl = firstImage(document, "og:image", "og:image:url", "og:image:secure_url", "twitter:image");
        return new Page(title, description, imageUrl);
    }

    private static String firstText(Document document, int max, String... keys) {
        for (String key : keys) {
            Element meta = meta(document, key);
            if (meta != null) {
                String value = clean(meta.attr("content"), max);
                if (value != null) {
                    return value;
                }
            }
        }
        return null;
    }

    private static String firstImage(Document document, String... keys) {
        for (String key : keys) {
            Element meta = meta(document, key);
            if (meta == null) {
                continue;
            }
            String url = meta.absUrl("content").strip();
            String lower = url.toLowerCase(Locale.ROOT);
            if ((lower.startsWith("https://") || lower.startsWith("http://")) && url.length() <= MAX_IMAGE_URL) {
                return url;
            }
        }
        return null;
    }

    /** {@code property}나 {@code name}이 {@code key}인 첫 {@code <meta>}. 대소문자를 가리지 않는다. */
    private static Element meta(Document document, String key) {
        for (Element meta : document.getElementsByTag("meta")) {
            if (key.equalsIgnoreCase(meta.attr("property").strip()) || key.equalsIgnoreCase(meta.attr("name").strip())) {
                if (!meta.attr("content").isBlank()) {
                    return meta;
                }
            }
        }
        return null;
    }

    static String clean(String value, int max) {
        if (value == null) {
            return null;
        }
        String collapsed = value.replaceAll("\\s+", " ").strip();
        if (collapsed.isEmpty()) {
            return null;
        }
        if (collapsed.codePointCount(0, collapsed.length()) <= max) {
            return collapsed;
        }
        return collapsed.substring(0, collapsed.offsetByCodePoints(0, max)).strip();
    }
}
