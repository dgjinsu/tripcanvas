package com.tripcanvas.api.push;

import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyPair;
import java.security.SecureRandom;
import java.security.interfaces.ECPrivateKey;
import java.security.interfaces.ECPublicKey;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * 웹 푸시 메시지 암호화(RFC 8291, {@code Content-Encoding: aes128gcm}, 결정 0092). 기기만 풀 수 있게 한다.
 *
 * <p>메시지마다 새 키 한 쌍(as)과 소금(salt)을 만든다. 기기의 공개 키(ua)와 ECDH로 비밀을 나누고,
 * 기기의 인증 값(auth)과 함께 HKDF-SHA256으로 내용 키(CEK)와 nonce를 만든 뒤 AES-128-GCM으로 감싼다.
 *
 * <p>레코드는 하나만 쓴다. 본문은 {@code salt(16) || rs(4) || idlen(1) || as 공개 키(65) || 암호문}이다.
 */
final class WebPushEncryption {

    /** 레코드 크기(rs). RFC 8291이 권하는 값이다. */
    static final int RECORD_SIZE = 4096;

    static final int SALT_LENGTH = 16;
    static final int AUTH_LENGTH = 16;
    static final int HEADER_LENGTH = SALT_LENGTH + 4 + 1 + P256.PUBLIC_KEY_LENGTH;

    private static final int TAG_LENGTH = 16;
    private static final byte PADDING_DELIMITER = 0x02;

    /**
     * 담을 수 있는 평문의 최대 바이트. 레코드 하나(4096 - 태그 16 - 구분자 1)에 들어가고,
     * 푸시 서비스가 받는 본문 4096바이트(머리 86바이트 포함)도 넘지 않는다.
     */
    static final int MAX_PLAINTEXT = RECORD_SIZE - HEADER_LENGTH - TAG_LENGTH - 1;

    private static final byte[] KEY_INFO = "WebPush: info\0".getBytes(StandardCharsets.US_ASCII);
    private static final byte[] CEK_INFO = "Content-Encoding: aes128gcm\0".getBytes(StandardCharsets.US_ASCII);
    private static final byte[] NONCE_INFO = "Content-Encoding: nonce\0".getBytes(StandardCharsets.US_ASCII);

    private static final SecureRandom RANDOM = new SecureRandom();

    private WebPushEncryption() {
    }

    /**
     * 키를 만드는 중간 값. RFC 8291 부록 A와 견주려고 모두 둔다.
     *
     * @param ecdhSecret ECDH로 나눈 32바이트
     * @param prkKey {@code HMAC(auth, ecdhSecret)}
     * @param ikm {@code HMAC(prkKey, key_info || 0x01)}
     * @param prk {@code HMAC(salt, ikm)}
     * @param cek 내용 키 16바이트
     * @param nonce 12바이트
     */
    record Secrets(byte[] ecdhSecret, byte[] prkKey, byte[] ikm, byte[] prk, byte[] cek, byte[] nonce) {
    }

    /** 새 키 한 쌍과 소금으로 암호화한다. */
    static byte[] encrypt(byte[] plaintext, ECPublicKey uaPublic, byte[] authSecret) {
        byte[] salt = new byte[SALT_LENGTH];
        RANDOM.nextBytes(salt);
        return encrypt(plaintext, uaPublic, authSecret, P256.generate(RANDOM), salt);
    }

    /**
     * 정한 키 한 쌍과 소금으로 암호화한다. 시험에서 RFC의 값을 넣으려고 따로 둔다.
     *
     * @throws IllegalArgumentException 평문이 {@link #MAX_PLAINTEXT}를 넘거나 인증 값·소금의 길이가 틀리면
     */
    static byte[] encrypt(byte[] plaintext, ECPublicKey uaPublic, byte[] authSecret, KeyPair asKeys, byte[] salt) {
        if (plaintext.length > MAX_PLAINTEXT) {
            throw new IllegalArgumentException("푸시 메시지는 " + MAX_PLAINTEXT + "바이트까지다.");
        }
        Secrets secrets = secrets((ECPrivateKey) asKeys.getPrivate(), (ECPublicKey) asKeys.getPublic(), uaPublic,
                authSecret, salt);
        byte[] padded = Arrays.copyOf(plaintext, plaintext.length + 1);
        padded[plaintext.length] = PADDING_DELIMITER;
        byte[] ciphertext;
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(secrets.cek(), "AES"),
                    new GCMParameterSpec(TAG_LENGTH * 8, secrets.nonce()));
            ciphertext = cipher.doFinal(padded);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("AES-GCM으로 암호화하지 못했다.", e);
        }
        byte[] asPublic = P256.encode((ECPublicKey) asKeys.getPublic());
        return ByteBuffer.allocate(HEADER_LENGTH + ciphertext.length)
                .put(salt)
                .putInt(RECORD_SIZE)
                .put((byte) asPublic.length)
                .put(asPublic)
                .put(ciphertext)
                .array();
    }

    /** 보내는 쪽(as)의 키와 기기(ua)의 공개 키, 인증 값, 소금으로 내용 키와 nonce를 만든다. */
    static Secrets secrets(ECPrivateKey asPrivate, ECPublicKey asPublic, ECPublicKey uaPublic, byte[] authSecret,
            byte[] salt) {
        if (authSecret == null || authSecret.length != AUTH_LENGTH) {
            throw new IllegalArgumentException("인증 값은 16바이트다.");
        }
        if (salt == null || salt.length != SALT_LENGTH) {
            throw new IllegalArgumentException("소금은 16바이트다.");
        }
        byte[] ecdhSecret = P256.ecdh(asPrivate, uaPublic);
        byte[] prkKey = hmac(authSecret, ecdhSecret);
        byte[] keyInfo = concat(KEY_INFO, P256.encode(uaPublic), P256.encode(asPublic), new byte[] {1});
        byte[] ikm = hmac(prkKey, keyInfo);
        byte[] prk = hmac(salt, ikm);
        byte[] cek = Arrays.copyOf(hmac(prk, concat(CEK_INFO, new byte[] {1})), 16);
        byte[] nonce = Arrays.copyOf(hmac(prk, concat(NONCE_INFO, new byte[] {1})), 12);
        return new Secrets(ecdhSecret, prkKey, ikm, prk, cek, nonce);
    }

    /** HMAC-SHA256. HKDF의 추출과, 길이가 32바이트 이하인 확장 한 번이 모두 이것이다. */
    static byte[] hmac(byte[] key, byte[] data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return mac.doFinal(data);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HMAC-SHA256을 하지 못했다.", e);
        }
    }

    private static byte[] concat(byte[]... parts) {
        int length = 0;
        for (byte[] part : parts) {
            length += part.length;
        }
        ByteBuffer buffer = ByteBuffer.allocate(length);
        for (byte[] part : parts) {
            buffer.put(part);
        }
        return buffer.array();
    }
}
