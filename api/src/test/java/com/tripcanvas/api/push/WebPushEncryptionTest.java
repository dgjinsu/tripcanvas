package com.tripcanvas.api.push;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.interfaces.ECPrivateKey;
import java.security.interfaces.ECPublicKey;
import java.util.Arrays;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 웹 푸시 메시지 암호화를 RFC 8291 부록 A의 값으로 본다(결정 0092). */
class WebPushEncryptionTest {

    // RFC 8291 부록 A. 모두 base64url이다.
    static final String PLAINTEXT = "V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24";
    static final String AS_PUBLIC =
            "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
    static final String AS_PRIVATE = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw";
    static final String UA_PUBLIC =
            "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
    static final String UA_PRIVATE = "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94";
    static final String SALT = "DGv6ra1nlYgDCS1FRnbzlw";
    static final String AUTH = "BTBZMqHH6r4Tts7J_aSIgg";

    static final String HEADER =
            "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
    static final String CIPHERTEXT =
            "8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ";

    @Test
    @DisplayName("중간 값(ECDH 비밀, PRK_key, IKM, PRK, CEK, NONCE)이 RFC 8291 부록 A와 같다")
    void intermediates() {
        WebPushEncryption.Secrets secrets = WebPushEncryption.secrets(P256.privateKey(bytes(AS_PRIVATE)),
                P256.publicKey(bytes(AS_PUBLIC)), P256.publicKey(bytes(UA_PUBLIC)), bytes(AUTH), bytes(SALT));

        assertThat(secrets.ecdhSecret()).isEqualTo(bytes("kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs"));
        assertThat(secrets.prkKey()).isEqualTo(bytes("Snr3JMxaHVDXHWJn5wdC52WjpCtd2EIEGBykDcZW32k"));
        assertThat(secrets.ikm()).isEqualTo(bytes("S4lYMb_L0FxCeq0WhDx813KgSYqU26kOyzWUdsXYyrg"));
        assertThat(secrets.prk()).isEqualTo(bytes("09_eUZGrsvxChDCGRCdkLiDXrReGOEVeSCdCcPBSJSc"));
        assertThat(secrets.cek()).isEqualTo(bytes("oIhVW04MRdy2XN9CiKLxTg"));
        assertThat(secrets.nonce()).isEqualTo(bytes("4h_95klXJ5E_qnoN"));
    }

    @Test
    @DisplayName("정한 키와 소금으로 암호화하면 본문이 RFC 8291 부록 A와 바이트까지 같다")
    void rfcVector() {
        byte[] body = WebPushEncryption.encrypt(bytes(PLAINTEXT), P256.publicKey(bytes(UA_PUBLIC)), bytes(AUTH),
                rfcSenderKeys(), bytes(SALT));

        byte[] header = bytes(HEADER);
        assertThat(header).hasSize(86);
        assertThat(Arrays.copyOf(body, 86)).isEqualTo(header);
        assertThat(Arrays.copyOfRange(body, 86, body.length)).isEqualTo(bytes(CIPHERTEXT));
    }

    @Test
    @DisplayName("기기가 비밀 키와 인증 값으로 풀면 처음 글이 나온다. RFC의 키와 새로 만든 키 모두")
    void roundTrip() {
        PushReceiver rfcDevice = new PushReceiver(P256.privateKey(bytes(UA_PRIVATE)), bytes(UA_PUBLIC), bytes(AUTH));
        byte[] fixed = WebPushEncryption.encrypt(bytes(PLAINTEXT), P256.publicKey(bytes(UA_PUBLIC)), bytes(AUTH),
                rfcSenderKeys(), bytes(SALT));
        assertThat(rfcDevice.decryptText(fixed)).isEqualTo("When I grow up, I want to be a watermelon");

        PushReceiver device = PushReceiver.create();
        byte[] message = "민지가 광안리 해변 댓글에서 나를 불렀어요 🍉".getBytes(StandardCharsets.UTF_8);
        byte[] first = WebPushEncryption.encrypt(message, P256.publicKey(bytes(device.p256dh())), bytes(device.auth()));
        byte[] second = WebPushEncryption.encrypt(message, P256.publicKey(bytes(device.p256dh())), bytes(device.auth()));

        assertThat(device.decrypt(first)).isEqualTo(message);
        assertThat(device.decrypt(second)).isEqualTo(message);
        // 메시지마다 소금과 보내는 쪽 키가 새로 생긴다.
        assertThat(Arrays.copyOf(first, 86)).isNotEqualTo(Arrays.copyOf(second, 86));
    }

    @Test
    @DisplayName("레코드 하나와 푸시 서비스의 4096바이트를 넘는 글은 받지 않는다")
    void tooLong() {
        PushReceiver device = PushReceiver.create();
        ECPublicKey ua = P256.publicKey(bytes(device.p256dh()));

        byte[] largest = WebPushEncryption.encrypt(new byte[WebPushEncryption.MAX_PLAINTEXT], ua, bytes(device.auth()));
        assertThat(largest).hasSize(4096);
        assertThat(device.decrypt(largest)).hasSize(WebPushEncryption.MAX_PLAINTEXT);
        assertThatThrownBy(() -> WebPushEncryption.encrypt(new byte[WebPushEncryption.MAX_PLAINTEXT + 1], ua,
                bytes(device.auth()))).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("기기의 공개 키는 곡선 위의 65바이트 점이어야 한다")
    void devicePublicKey() {
        byte[] good = bytes(UA_PUBLIC);
        assertThat(P256.encode(P256.publicKey(good))).isEqualTo(good);

        byte[] offCurve = good.clone();
        offCurve[64] ^= 1;
        byte[] compressedPrefix = good.clone();
        compressedPrefix[0] = 0x02;
        assertThatThrownBy(() -> P256.publicKey(offCurve)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> P256.publicKey(compressedPrefix)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> P256.publicKey(Arrays.copyOf(good, 64))).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> P256.publicKey(new byte[65])).isInstanceOf(IllegalArgumentException.class);
    }

    static KeyPair rfcSenderKeys() {
        ECPublicKey asPublic = P256.publicKey(bytes(AS_PUBLIC));
        ECPrivateKey asPrivate = P256.privateKey(bytes(AS_PRIVATE));
        return new KeyPair(asPublic, asPrivate);
    }

    static byte[] bytes(String base64Url) {
        return P256.decodeBase64Url(base64Url);
    }
}
