package com.tripcanvas.api.push;

import java.math.BigInteger;
import java.security.AlgorithmParameters;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.SecureRandom;
import java.security.interfaces.ECPrivateKey;
import java.security.interfaces.ECPublicKey;
import java.security.spec.ECFieldFp;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.ECParameterSpec;
import java.security.spec.ECPoint;
import java.security.spec.ECPrivateKeySpec;
import java.security.spec.ECPublicKeySpec;
import java.util.Arrays;
import java.util.Base64;
import javax.crypto.KeyAgreement;

/**
 * 웹 푸시가 쓰는 P-256 타원 곡선 도우미(결정 0092). JDK 암호 기능만 쓴다.
 *
 * <p>공개 키는 압축하지 않은 점 65바이트({@code 0x04 || X || Y})이고, 비밀 키는 32바이트 수다.
 * 브라우저의 {@code PushSubscription}과 {@code web-push generate-vapid-keys}가 같은 모양을 쓴다.
 */
final class P256 {

    /** 압축하지 않은 공개 키의 길이. */
    static final int PUBLIC_KEY_LENGTH = 65;

    /** 비밀 키와 좌표 하나의 길이. */
    static final int SCALAR_LENGTH = 32;

    static final ECParameterSpec PARAMS = parameters();

    private static final BigInteger PRIME = ((ECFieldFp) PARAMS.getCurve().getField()).getP();

    private P256() {
    }

    /**
     * 65바이트 공개 키를 읽는다. 곡선 위의 점인지 직접 확인한다. JDK의 {@code KeyFactory}는 확인하지 않는다.
     *
     * @throws IllegalArgumentException 길이, 첫 바이트, 좌표 범위가 틀리거나 곡선 위의 점이 아니면
     */
    static ECPublicKey publicKey(byte[] uncompressed) {
        if (uncompressed == null || uncompressed.length != PUBLIC_KEY_LENGTH || uncompressed[0] != 0x04) {
            throw new IllegalArgumentException("P-256 공개 키는 0x04로 시작하는 65바이트다.");
        }
        BigInteger x = new BigInteger(1, Arrays.copyOfRange(uncompressed, 1, 1 + SCALAR_LENGTH));
        BigInteger y = new BigInteger(1, Arrays.copyOfRange(uncompressed, 1 + SCALAR_LENGTH, PUBLIC_KEY_LENGTH));
        if (!isOnCurve(x, y)) {
            throw new IllegalArgumentException("P-256 곡선 위의 점이 아니다.");
        }
        try {
            return (ECPublicKey) KeyFactory.getInstance("EC")
                    .generatePublic(new ECPublicKeySpec(new ECPoint(x, y), PARAMS));
        } catch (GeneralSecurityException e) {
            throw new IllegalArgumentException("P-256 공개 키를 만들지 못했다.", e);
        }
    }

    /**
     * 32바이트 비밀 키를 읽는다. 1 이상, 곡선의 차수(n) 미만이어야 한다.
     *
     * @throws IllegalArgumentException 길이나 범위가 틀리면
     */
    static ECPrivateKey privateKey(byte[] scalar) {
        if (scalar == null || scalar.length != SCALAR_LENGTH) {
            throw new IllegalArgumentException("P-256 비밀 키는 32바이트다.");
        }
        BigInteger d = new BigInteger(1, scalar);
        if (d.signum() <= 0 || d.compareTo(PARAMS.getOrder()) >= 0) {
            throw new IllegalArgumentException("P-256 비밀 키가 범위 밖이다.");
        }
        try {
            return (ECPrivateKey) KeyFactory.getInstance("EC").generatePrivate(new ECPrivateKeySpec(d, PARAMS));
        } catch (GeneralSecurityException e) {
            throw new IllegalArgumentException("P-256 비밀 키를 만들지 못했다.", e);
        }
    }

    /** 공개 키를 65바이트({@code 0x04 || X || Y})로 쓴다. */
    static byte[] encode(ECPublicKey key) {
        byte[] out = new byte[PUBLIC_KEY_LENGTH];
        out[0] = 0x04;
        writeFixed(key.getW().getAffineX(), out, 1);
        writeFixed(key.getW().getAffineY(), out, 1 + SCALAR_LENGTH);
        return out;
    }

    /** 새 키 한 쌍. 메시지마다 새로 만드는 암호화용 키(RFC 8291)에 쓴다. */
    static KeyPair generate(SecureRandom random) {
        try {
            KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
            generator.initialize(new ECGenParameterSpec("secp256r1"), random);
            return generator.generateKeyPair();
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("P-256 키를 만들지 못했다.", e);
        }
    }

    /** ECDH로 나눈 비밀. 두 사람이 같은 32바이트(점의 X 좌표)를 얻는다. */
    static byte[] ecdh(ECPrivateKey mine, ECPublicKey theirs) {
        try {
            KeyAgreement agreement = KeyAgreement.getInstance("ECDH");
            agreement.init(mine);
            agreement.doPhase(theirs, true);
            return agreement.generateSecret();
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("ECDH를 하지 못했다.", e);
        }
    }

    /** y² = x³ + ax + b (mod p). 좌표는 0 이상 p 미만이어야 한다. */
    static boolean isOnCurve(BigInteger x, BigInteger y) {
        if (x.signum() < 0 || y.signum() < 0 || x.compareTo(PRIME) >= 0 || y.compareTo(PRIME) >= 0) {
            return false;
        }
        BigInteger a = PARAMS.getCurve().getA();
        BigInteger b = PARAMS.getCurve().getB();
        BigInteger left = y.multiply(y).mod(PRIME);
        BigInteger right = x.pow(3).add(a.multiply(x)).add(b).mod(PRIME);
        return left.equals(right);
    }

    /** base64url을 읽는다. 끝의 {@code =}는 있어도 없어도 된다. 틀리면 {@link IllegalArgumentException}이다. */
    static byte[] decodeBase64Url(String value) {
        if (value == null) {
            throw new IllegalArgumentException("값이 없다.");
        }
        return Base64.getUrlDecoder().decode(value);
    }

    /** 끝의 {@code =} 없이 base64url로 쓴다. */
    static String encodeBase64Url(byte[] bytes) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static void writeFixed(BigInteger value, byte[] out, int offset) {
        byte[] raw = value.toByteArray();
        int start = Math.max(0, raw.length - SCALAR_LENGTH);
        int length = raw.length - start;
        System.arraycopy(raw, start, out, offset + SCALAR_LENGTH - length, length);
    }

    private static ECParameterSpec parameters() {
        try {
            AlgorithmParameters parameters = AlgorithmParameters.getInstance("EC");
            parameters.init(new ECGenParameterSpec("secp256r1"));
            return parameters.getParameterSpec(ECParameterSpec.class);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("JDK에 P-256(secp256r1)이 없다.", e);
        }
    }
}
