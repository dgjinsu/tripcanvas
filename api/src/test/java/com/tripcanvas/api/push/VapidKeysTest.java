package com.tripcanvas.api.push;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.jayway.jsonpath.JsonPath;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.Signature;
import java.security.interfaces.ECPublicKey;
import java.time.Instant;
import java.util.Arrays;
import java.util.Map;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** VAPID 키 읽기와 서명(RFC 8292, 결정 0092). */
class VapidKeysTest {

    private static final String PUBLIC_KEY = WebPushEncryptionTest.AS_PUBLIC;
    private static final String PRIVATE_KEY = WebPushEncryptionTest.AS_PRIVATE;

    @Test
    @DisplayName("둘 다 비면 푸시를 끈다(null)")
    void off() {
        assertThat(VapidKeys.parse(null, null)).isNull();
        assertThat(VapidKeys.parse("", "")).isNull();
        assertThat(VapidKeys.parse("  ", "")).isNull();
    }

    @Test
    @DisplayName("하나만 있으면 서버가 뜨지 않는다. 메시지에 키 값을 담지 않는다")
    void oneMissing() {
        assertThatThrownBy(() -> VapidKeys.parse(PUBLIC_KEY, ""))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("VAPID_PRIVATE_KEY")
                .hasMessageNotContaining(PUBLIC_KEY);
        assertThatThrownBy(() -> VapidKeys.parse(null, PRIVATE_KEY))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("VAPID_PUBLIC_KEY")
                .hasMessageNotContaining(PRIVATE_KEY);
    }

    @Test
    @DisplayName("공개 키가 비밀 키의 짝이 아니면 서버가 뜨지 않는다")
    void mismatch() {
        assertThatThrownBy(() -> VapidKeys.parse(WebPushEncryptionTest.UA_PUBLIC, PRIVATE_KEY))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("짝이 아니다");
        assertThatThrownBy(() -> VapidKeys.parse(PUBLIC_KEY, WebPushEncryptionTest.UA_PRIVATE))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("짝이 아니다");
    }

    @Test
    @DisplayName("모양이 틀리면 서버가 뜨지 않는다: base64url이 아니거나, 길이가 틀리거나, 곡선 밖의 점이거나, 비밀 키가 범위 밖")
    void malformed() {
        byte[] point = P256.decodeBase64Url(PUBLIC_KEY);
        byte[] offCurve = point.clone();
        offCurve[40] ^= 1;
        byte[] secret = P256.decodeBase64Url(PRIVATE_KEY);
        String[] badPublic = {
                "!!!not-base64!!!",
                PUBLIC_KEY.replace('_', '/'),
                P256.encodeBase64Url(Arrays.copyOf(point, 64)),
                P256.encodeBase64Url(offCurve),
                P256.encodeBase64Url(new byte[65]),
        };
        for (String value : badPublic) {
            assertThatThrownBy(() -> VapidKeys.parse(value, PRIVATE_KEY)).as(value)
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("VAPID_PUBLIC_KEY");
        }
        byte[] allOnes = new byte[32];
        Arrays.fill(allOnes, (byte) 0xFF);
        String[] badPrivate = {
                "@@@",
                P256.encodeBase64Url(Arrays.copyOf(secret, 31)),
                P256.encodeBase64Url(new byte[32]),
                P256.encodeBase64Url(allOnes),
        };
        for (String value : badPrivate) {
            assertThatThrownBy(() -> VapidKeys.parse(PUBLIC_KEY, value)).as(value)
                    .isInstanceOf(IllegalArgumentException.class)
                    .hasMessageContaining("VAPID_PRIVATE_KEY")
                    .hasMessageNotContaining(value);
        }
    }

    @Test
    @DisplayName("끝의 = 가 있어도 읽는다. 공개 키는 = 없이 돌려준다")
    void padding() {
        VapidKeys keys = VapidKeys.parse(PUBLIC_KEY + "=", PRIVATE_KEY + "=");

        assertThat(keys.publicKey()).isEqualTo(PUBLIC_KEY);
        assertThat(keys.toString()).doesNotContain(PRIVATE_KEY);
    }

    @Test
    @DisplayName("Authorization은 vapid t={JWT}, k={공개 키}다. JWT는 ES256이고 공개 키로 서명이 맞는다")
    void jwt() throws Exception {
        VapidKeys keys = VapidKeys.parse(PUBLIC_KEY, PRIVATE_KEY);
        Instant now = Instant.parse("2026-12-21T09:00:00Z");

        String authorization = keys.authorization(URI.create("https://fcm.googleapis.com/fcm/send/abc:def"),
                "mailto:push@tripcanvas.test", now);

        assertThat(authorization).startsWith("vapid t=").endsWith(", k=" + PUBLIC_KEY);
        String jwt = authorization.substring("vapid t=".length(), authorization.indexOf(", k="));
        Map<String, Object> claims = verify(jwt, keys.ecPublicKey());
        assertThat(claims).containsExactlyInAnyOrderEntriesOf(Map.of(
                "aud", "https://fcm.googleapis.com",
                "exp", (int) now.plusSeconds(12 * 3600).getEpochSecond(),
                "sub", "mailto:push@tripcanvas.test"));
    }

    @Test
    @DisplayName("sub가 비면 넣지 않는다")
    void noSubject() throws Exception {
        VapidKeys keys = VapidKeys.parse(PUBLIC_KEY, PRIVATE_KEY);

        Map<String, Object> claims = verify(keys.jwt("https://updates.push.services.mozilla.com", "", Instant.now()),
                keys.ecPublicKey());

        assertThat(claims).containsOnlyKeys("aud", "exp");
    }

    @Test
    @DisplayName("aud는 푸시 주소의 출처다. 기본 포트는 빼고 다른 포트는 붙인다")
    void audience() {
        assertThat(VapidKeys.audience(URI.create("https://web.push.apple.com/QGx?x=1"))).isEqualTo("https://web.push.apple.com");
        assertThat(VapidKeys.audience(URI.create("https://FCM.googleapis.com:443/fcm/send/a")))
                .isEqualTo("https://fcm.googleapis.com");
        assertThat(VapidKeys.audience(URI.create("https://fcm.googleapis.com:8443/a")))
                .isEqualTo("https://fcm.googleapis.com:8443");
        assertThat(VapidKeys.audience(URI.create("http://127.0.0.1:5000/push/1"))).isEqualTo("http://127.0.0.1:5000");
        assertThat(VapidKeys.audience(URI.create("http://localhost:80/push"))).isEqualTo("http://localhost");
    }

    /** 서버 코드와 따로 JWT의 머리와 서명을 확인하고 내용을 읽는다. */
    static Map<String, Object> verify(String jwt, ECPublicKey publicKey) throws Exception {
        String[] parts = jwt.split("\\.");
        assertThat(parts).hasSize(3);
        assertThat(jwt).doesNotContain("=");
        String header = new String(P256.decodeBase64Url(parts[0]), StandardCharsets.UTF_8);
        assertThat(JsonPath.<Map<String, Object>>read(header, "$")).isEqualTo(Map.of("typ", "JWT", "alg", "ES256"));
        byte[] signature = P256.decodeBase64Url(parts[2]);
        assertThat(signature).hasSize(64);
        Signature verifier = Signature.getInstance("SHA256withECDSAinP1363Format");
        verifier.initVerify(publicKey);
        verifier.update((parts[0] + "." + parts[1]).getBytes(StandardCharsets.US_ASCII));
        assertThat(verifier.verify(signature)).as("서명").isTrue();
        return JsonPath.read(new String(P256.decodeBase64Url(parts[1]), StandardCharsets.UTF_8), "$");
    }
}
