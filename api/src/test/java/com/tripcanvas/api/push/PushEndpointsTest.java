package com.tripcanvas.api.push;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 받을 수 있는 푸시 주소(결정 0092). 운영 설정의 호스트 목록으로 본다. */
class PushEndpointsTest {

    private final PushEndpoints production = new PushEndpoints(List.of("fcm.googleapis.com",
            "updates.push.services.mozilla.com", "*.push.apple.com", "*.notify.windows.com"), true);

    @Test
    @DisplayName("네 푸시 서비스의 https 주소를 받는다")
    void knownServices() {
        assertThat(production.parse("https://fcm.googleapis.com/fcm/send/dGVzdA:APA91bH-x_y")).isNotNull();
        assertThat(production.parse("https://updates.push.services.mozilla.com/wpush/v2/gAAAAABk")).isNotNull();
        assertThat(production.parse("https://web.push.apple.com/QGxkZjEyMw")).isNotNull();
        assertThat(production.parse("https://wns2-par02p.notify.windows.com/w/?token=BQYAAAD%2b")).isNotNull();
        assertThat(production.parse("https://FCM.GoogleAPIs.com/fcm/send/a")).isNotNull();
    }

    @Test
    @DisplayName("다른 호스트, http, 사용자 정보, 비슷한 이름, 상대 주소, 공백과 ASCII 밖의 글자, 1000자 넘는 주소는 받지 않는다")
    void rejects() {
        List<String> bad = List.of(
                "http://fcm.googleapis.com/fcm/send/a",
                "https://evil.example.com/fcm.googleapis.com",
                "https://fcm.googleapis.com.evil.example.com/a",
                "https://user@fcm.googleapis.com/a",
                "https://user:pass@fcm.googleapis.com/a",
                "https://push.apple.com/a",
                "https://evilpush.apple.com/a",
                "https://notify.windows.com.example.com/a",
                "https://127.0.0.1/a",
                "https://localhost/a",
                "https://fcm.googleapis.com./a",
                "/fcm/send/a",
                "fcm.googleapis.com/fcm/send/a",
                "mailto:fcm.googleapis.com",
                "ftp://fcm.googleapis.com/a",
                "https://fcm.googleapis.com/a b",
                "https://fcm.googleapis.com/가",
                "https://fcm.googleapis.com/a\u0000",
                "https://fcm.googleapis.com/" + "a".repeat(1000),
                "",
                "https://");
        for (String endpoint : bad) {
            assertThat(production.parse(endpoint)).as(endpoint).isNull();
        }
        assertThat(production.parse(null)).isNull();
    }

    @Test
    @DisplayName("https만 받는 설정을 끄면 정한 호스트의 http도 받는다. 다른 스킴은 그래도 받지 않는다")
    void httpOnlyWhenAllowed() {
        PushEndpoints test = new PushEndpoints(List.of("127.0.0.1", " Localhost "), false);

        assertThat(test.parse("http://127.0.0.1:5000/push/1")).isNotNull();
        assertThat(test.parse("http://localhost:5000/push/1")).isNotNull();
        assertThat(test.parse("ftp://127.0.0.1/push/1")).isNull();
        assertThat(test.parse("http://10.0.0.1/push/1")).isNull();
    }
}
