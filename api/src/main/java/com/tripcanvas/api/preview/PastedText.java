package com.tripcanvas.api.preview;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 붙여 넣은 글을 줄마다 링크와 장소 이름으로 나눈다(F-11 '붙여넣기 처리' 1단계).
 *
 * <ul>
 *   <li>앞뒤 공백을 지우고 빈 줄은 건너뛴다.
 *   <li>줄에 {@code http://}나 {@code https://}로 시작하는 낱말이 있으면 링크 줄이다. 링크마다 조각 하나가 된다.
 *       링크 옆의 글은 버리고, 조각의 {@code line}에만 남는다.
 *   <li>링크가 없는 줄은 장소 이름이다. 앞의 목록 표시({@code -}, {@code *}, {@code •}, {@code 1.}, {@code 1)})를 뗀다.
 *   <li>같은 링크나 같은 이름이 다시 나오면 처음 것만 남긴다.
 * </ul>
 */
final class PastedText {

    private static final Pattern URL = Pattern.compile("(?i)\\bhttps?://\\S+");
    private static final Pattern BULLET = Pattern.compile("^(?:[-*•·▪◦‣]+\\s*|\\d{1,3}[.)]\\s+)");
    private static final String TRAILING_PUNCTUATION = ".,;:!?'\"";

    private PastedText() {
    }

    /** 나눈 조각 하나. */
    sealed interface Piece permits Name, Link {

        /** 조각이 나온 줄. 앞뒤 공백만 지웠다. */
        String line();
    }

    /** 장소 이름 줄. */
    record Name(String line, String name) implements Piece {
    }

    /** 줄 안의 링크 하나. {@code url}은 붙여 넣은 글 그대로다. 끝에 붙은 문장 부호만 뗐다. */
    record Link(String line, String url) implements Piece {
    }

    static List<Piece> split(String text) {
        List<Piece> pieces = new ArrayList<>();
        Set<String> seen = new LinkedHashSet<>();
        for (String raw : text.split("\\R")) {
            String line = raw.strip();
            if (line.isEmpty()) {
                continue;
            }
            Matcher matcher = URL.matcher(line);
            boolean hasLink = false;
            while (matcher.find()) {
                hasLink = true;
                String url = trimTrailing(matcher.group());
                if (seen.add("link:" + url)) {
                    pieces.add(new Link(line, url));
                }
            }
            if (hasLink) {
                continue;
            }
            String name = BULLET.matcher(line).replaceFirst("").strip();
            if (!name.isEmpty() && seen.add("name:" + name)) {
                pieces.add(new Name(line, name));
            }
        }
        return pieces;
    }

    /** 문장 끝의 마침표·쉼표와 짝이 없는 닫는 괄호를 뗀다. 위키백과 주소처럼 짝이 맞는 괄호는 둔다. */
    static String trimTrailing(String url) {
        String result = url;
        while (!result.isEmpty()) {
            char last = result.charAt(result.length() - 1);
            boolean strip = TRAILING_PUNCTUATION.indexOf(last) >= 0
                    || last == ')' && count(result, '(') < count(result, ')')
                    || last == ']' && count(result, '[') < count(result, ']')
                    || last == '>';
            if (!strip) {
                break;
            }
            result = result.substring(0, result.length() - 1);
        }
        return result;
    }

    private static long count(String value, char c) {
        return value.chars().filter(ch -> ch == c).count();
    }
}
