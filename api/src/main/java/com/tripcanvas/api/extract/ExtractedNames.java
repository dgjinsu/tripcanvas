package com.tripcanvas.api.extract;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * AI가 돌려준 장소 이름을 거른다(결정 0081). AI의 답은 믿을 수 없는 입력이다. 붙여 넣은 글에 지시가 숨어 있을 수 있다.
 *
 * <p>남기는 이름은 붙여 넣은 글에 그대로 있는 말뿐이다. 그래서 AI가 지어낸 말이나 글 밖의 지시는 이름이 되지 못한다.
 */
final class ExtractedNames {

    /** 한 번에 돌려주는 이름 수. 붙여넣기의 후보 수 상한과 같다. */
    static final int MAX_NAMES = 20;

    /** 이름 하나의 길이(글자). 장소 검색어 상한(100자)보다 짧다. */
    static final int MAX_NAME_LENGTH = 50;

    private ExtractedNames() {
    }

    /**
     * 이름을 다듬고 거른다. 나온 순서를 지키고, 같은 이름은 처음 것만 남기고, 앞에서부터 {@link #MAX_NAMES}개까지 준다.
     *
     * @param raw AI가 돌려준 이름들. {@code null}이 섞여도 된다
     * @param pasted 사람이 붙여 넣은 글
     */
    static List<String> clean(List<String> raw, String pasted) {
        String haystack = comparable(pasted);
        Set<String> seen = new LinkedHashSet<>();
        List<String> names = new ArrayList<>();
        for (String candidate : raw) {
            if (names.size() == MAX_NAMES) {
                break;
            }
            String name = tidy(candidate);
            if (name.isEmpty() || name.codePointCount(0, name.length()) > MAX_NAME_LENGTH) {
                continue;
            }
            String key = comparable(name);
            if (!haystack.contains(key) || !seen.add(key)) {
                continue;
            }
            names.add(name);
        }
        return names;
    }

    /** 제어 문자와 줄바꿈을 공백으로 바꾸고, 이어진 공백을 하나로 줄이고, 앞뒤 공백을 지운다. */
    static String tidy(String value) {
        if (value == null) {
            return "";
        }
        StringBuilder out = new StringBuilder(value.length());
        boolean space = false;
        for (int i = 0; i < value.length(); ) {
            int codePoint = value.codePointAt(i);
            i += Character.charCount(codePoint);
            boolean blank = Character.isWhitespace(codePoint) || Character.isSpaceChar(codePoint)
                    || Character.isISOControl(codePoint) || Character.getType(codePoint) == Character.FORMAT;
            if (blank) {
                space = !out.isEmpty();
                continue;
            }
            if (space) {
                out.append(' ');
                space = false;
            }
            out.appendCodePoint(codePoint);
        }
        return out.toString();
    }

    /** 견줄 때만 쓰는 모양. 공백을 하나로 줄이고 영어 대소문자를 가리지 않는다. */
    private static String comparable(String value) {
        return tidy(value).toLowerCase(Locale.ROOT);
    }
}
