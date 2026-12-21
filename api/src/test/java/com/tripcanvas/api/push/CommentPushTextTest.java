package com.tripcanvas.api.push;

import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.push.CommentPushText.Kind;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 댓글 알림의 제목과 내용 글(결정 0092). */
class CommentPushTextTest {

    @Test
    @DisplayName("받침이 있으면 '이', 없으면 '가'다. 한글이 아니면 '가'다. web/src/text/korean.ts와 같다")
    void subjectParticle() {
        assertThat(CommentPushText.withSubject("민지")).isEqualTo("민지가");
        assertThat(CommentPushText.withSubject("서연")).isEqualTo("서연이");
        assertThat(CommentPushText.withSubject("준호")).isEqualTo("준호가");
        assertThat(CommentPushText.withSubject("하늘")).isEqualTo("하늘이");
        assertThat(CommentPushText.withSubject("Alex")).isEqualTo("Alex가");
        assertThat(CommentPushText.withSubject("민지2")).isEqualTo("민지2가");
        assertThat(CommentPushText.withSubject("")).isEqualTo("가");
    }

    @Test
    @DisplayName("제목: 나를 불렀어요와 새 댓글")
    void titles() {
        assertThat(CommentPushText.title(Kind.MENTION, "민지", "광안리 해변"))
                .isEqualTo("민지가 광안리 해변 댓글에서 나를 불렀어요");
        assertThat(CommentPushText.title(Kind.COMMENT, "서연", "광안리 해변"))
                .isEqualTo("서연이 광안리 해변에 댓글을 남겼어요");
    }

    @Test
    @DisplayName("<@id>는 @이름, 모르는 id는 @알 수 없는 사람이다. 공백과 줄바꿈은 한 칸이 된다")
    void body() {
        Map<String, String> names = Map.of("0195a", "민지", "0195b", "$1 \\준호");

        assertThat(CommentPushText.body("<@0195a>  밤에\n\n다시\t와도 <@0195b> <@zzz> 좋을 것 같아요 ", names, 120))
                .isEqualTo("@민지 밤에 다시 와도 @$1 \\준호 @알 수 없는 사람 좋을 것 같아요");
        assertThat(CommentPushText.body("<@> <@a b> <@0195a", names, 120)).isEqualTo("<@> <@a b> <@0195a");
    }

    @Test
    @DisplayName("120자(코드 포인트)를 넘으면 자르고 …를 붙인다. 이모지를 반으로 자르지 않는다")
    void cut() {
        String exactly = "가".repeat(120);
        assertThat(CommentPushText.body(exactly, Map.of(), 120)).isEqualTo(exactly);
        assertThat(CommentPushText.body(exactly + "나", Map.of(), 120)).isEqualTo(exactly + "…");

        String emoji = "🍉".repeat(121);
        String cut = CommentPushText.body(emoji, Map.of(), 120);
        assertThat(cut).isEqualTo("🍉".repeat(120) + "…");
        assertThat(cut.codePointCount(0, cut.length())).isEqualTo(121);
    }
}
