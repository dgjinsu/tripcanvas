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
import javax.crypto.KeyAgreement;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * 시험용 기기. 브라우저처럼 P-256 키 한 쌍과 인증 값을 갖고, 받은 푸시 본문을 푼다(RFC 8291의 받는 쪽).
 *
 * <p>푸는 쪽은 서버 코드({@link WebPushEncryption})를 쓰지 않고 따로 짰다. 같은 실수가 양쪽에 있으면 시험이 잡지 못한다.
 */
public final class PushReceiver {

    private final ECPrivateKey privateKey;
    private final byte[] publicKey;
    private final byte[] auth;

    public PushReceiver(ECPrivateKey privateKey, byte[] publicKey, byte[] auth) {
        this.privateKey = privateKey;
        this.publicKey = publicKey.clone();
        this.auth = auth.clone();
    }

    /** 새 기기. */
    public static PushReceiver create() {
        SecureRandom random = new SecureRandom();
        KeyPair keys = P256.generate(random);
        byte[] auth = new byte[16];
        random.nextBytes(auth);
        return new PushReceiver((ECPrivateKey) keys.getPrivate(), P256.encode((ECPublicKey) keys.getPublic()), auth);
    }

    /** {@code keys.p256dh}. 브라우저처럼 끝의 {@code =} 없이 쓴다. */
    public String p256dh() {
        return P256.encodeBase64Url(publicKey);
    }

    /** {@code keys.auth}. */
    public String auth() {
        return P256.encodeBase64Url(auth);
    }

    /** 받은 본문을 풀어 UTF-8 글로 돌려준다. */
    public String decryptText(byte[] body) {
        return new String(decrypt(body), StandardCharsets.UTF_8);
    }

    /** 받은 본문({@code aes128gcm})을 푼다. 레코드가 하나라고 본다. */
    public byte[] decrypt(byte[] body) {
        try {
            ByteBuffer in = ByteBuffer.wrap(body);
            byte[] salt = new byte[16];
            in.get(salt);
            int recordSize = in.getInt();
            int idLength = in.get() & 0xFF;
            byte[] senderPublic = new byte[idLength];
            in.get(senderPublic);
            byte[] ciphertext = new byte[in.remaining()];
            in.get(ciphertext);
            if (ciphertext.length > recordSize) {
                throw new AssertionError("레코드가 하나보다 길다.");
            }

            KeyAgreement agreement = KeyAgreement.getInstance("ECDH");
            agreement.init(privateKey);
            agreement.doPhase(P256.publicKey(senderPublic), true);
            byte[] ecdhSecret = agreement.generateSecret();

            byte[] prkKey = hmac(auth, ecdhSecret);
            byte[] keyInfo = ByteBuffer.allocate(14 + 65 + 65 + 1)
                    .put("WebPush: info\0".getBytes(StandardCharsets.US_ASCII))
                    .put(publicKey)
                    .put(senderPublic)
                    .put((byte) 1)
                    .array();
            byte[] ikm = hmac(prkKey, keyInfo);
            byte[] prk = hmac(salt, ikm);
            byte[] cek = Arrays.copyOf(hmac(prk, info("Content-Encoding: aes128gcm\0")), 16);
            byte[] nonce = Arrays.copyOf(hmac(prk, info("Content-Encoding: nonce\0")), 12);

            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(cek, "AES"), new GCMParameterSpec(128, nonce));
            byte[] padded = cipher.doFinal(ciphertext);
            int end = padded.length - 1;
            while (end >= 0 && padded[end] == 0) {
                end--;
            }
            if (end < 0 || padded[end] != 0x02) {
                throw new AssertionError("마지막 레코드의 구분자(0x02)가 없다.");
            }
            return Arrays.copyOf(padded, end);
        } catch (GeneralSecurityException e) {
            throw new AssertionError("푸시 본문을 풀지 못했다.", e);
        }
    }

    private static byte[] info(String label) {
        byte[] text = label.getBytes(StandardCharsets.US_ASCII);
        byte[] out = Arrays.copyOf(text, text.length + 1);
        out[text.length] = 1;
        return out;
    }

    private static byte[] hmac(byte[] key, byte[] data) throws GeneralSecurityException {
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(key, "HmacSHA256"));
        return mac.doFinal(data);
    }
}
