package com.tripcanvas.api.push;

import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 댓글 알림의 제목과 내용 글(결정 0092). 화면의 {@code web/src/text/korean.ts}와 같은 조사 규칙을 쓴다.
 *
 * <ul>
 *   <li>나를 불렀어요: {@code 민지가 광안리 해변 댓글에서 나를 불렀어요}
 *   <li>새 댓글: {@code 서연이 광안리 해변에 댓글을 남겼어요}
 * </ul>
 */
final class CommentPushText {

    /** 알림 내용 글의 최대 글자 수(코드 포인트). 넘으면 자르고 말줄임표를 붙인다. */
    static final int MAX_BODY = 120;

    static final String UNKNOWN_PERSON = "알 수 없는 사람";

    /** 댓글 글 안의 부르기. {@code <@참여자 id>}다(결정 0075). */
    static final Pattern MENTION = Pattern.compile("<@([0-9A-Za-z_-]{1,64})>");

    private static final Pattern SPACES = Pattern.compile("\\s+", Pattern.UNICODE_CHARACTER_CLASS);

    private static final int HANGUL_START = 0xAC00;
    private static final int HANGUL_END = 0xD7A3;

    private CommentPushText() {
    }

    /** 알림의 종류. 값은 알림 내용의 {@code kind}다. */
    enum Kind {
        MENTION("mention"), COMMENT("comment");

        private final String value;

        Kind(String value) {
            this.value = value;
        }

        String value() {
            return value;
        }
    }

    static String title(Kind kind, String sender, String place) {
        return switch (kind) {
            case MENTION -> withSubject(sender) + " " + place + " 댓글에서 나를 불렀어요";
            case COMMENT -> withSubject(sender) + " " + place + "에 댓글을 남겼어요";
        };
    }

    /**
     * 댓글 글을 알림 내용으로 바꾼다. {@code <@id>}는 {@code @이름}이 되고, 모르는 id는 {@code @알 수 없는 사람}이다.
     * 공백과 줄바꿈은 한 칸으로 줄이고, {@code maxLength}자(코드 포인트)를 넘으면 잘라 {@code …}를 붙인다.
     */
    static String body(String text, Map<String, String> names, int maxLength) {
        Matcher matcher = MENTION.matcher(text);
        String replaced = matcher.replaceAll(match -> Matcher.quoteReplacement(
                "@" + names.getOrDefault(match.group(1), UNKNOWN_PERSON)));
        String collapsed = SPACES.matcher(replaced).replaceAll(" ").strip();
        if (collapsed.codePointCount(0, collapsed.length()) <= maxLength) {
            return collapsed;
        }
        int end = collapsed.offsetByCodePoints(0, maxLength);
        return collapsed.substring(0, end).stripTrailing() + "…";
    }

    /** {@code 민지가}, {@code 서연이}. 마지막 글자가 받침 있는 한글이면 "이", 아니면 "가"다. */
    static String withSubject(String name) {
        return name + (hasFinalConsonant(name) ? "이" : "가");
    }

    static boolean hasFinalConsonant(String word) {
        String trimmed = word.strip();
        if (trimmed.isEmpty()) {
            return false;
        }
        int last = trimmed.codePointBefore(trimmed.length());
        if (last < HANGUL_START || last > HANGUL_END) {
            return false;
        }
        return (last - HANGUL_START) % 28 != 0;
    }
}
