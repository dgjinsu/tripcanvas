package com.tripcanvas.api.push;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.Signature;
import java.security.interfaces.ECPrivateKey;
import java.security.interfaces.ECPublicKey;
import java.time.Duration;
import java.time.Instant;
import java.util.Locale;

/**
 * 푸시 서비스에 우리 서버를 알리는 VAPID 키(RFC 8292, 결정 0092). 환경 변수 {@code VAPID_PUBLIC_KEY}, {@code VAPID_PRIVATE_KEY}다.
 *
 * <ul>
 *   <li>공개 키는 압축하지 않은 P-256 점 65바이트의 base64url이고, 비밀 키는 32바이트 수의 base64url이다.
 *       {@code node infra/vapid-keys.mjs}와 {@code web-push generate-vapid-keys}가 이 모양으로 만든다.
 *   <li>둘 다 비면 푸시를 끈다({@link #parse}가 {@code null}). 하나만 있거나, 모양이 틀리거나, 짝이 아니면 서버가 뜨지 않는다.
 *   <li>키 값은 오류 메시지와 로그에 담지 않는다.
 * </ul>
 */
final class VapidKeys {

    /** 서명(JWT)이 유효한 시간. RFC 8292는 24시간을 넘지 말라고 한다. */
    static final Duration TOKEN_LIFETIME = Duration.ofHours(12);

    private static final String JWT_HEADER = "{\"typ\":\"JWT\",\"alg\":\"ES256\"}";
    private static final String SIGNATURE_ALGORITHM = "SHA256withECDSAinP1363Format";

    private final ECPublicKey publicKey;
    private final ECPrivateKey privateKey;
    private final String encodedPublicKey;

    private VapidKeys(ECPublicKey publicKey, ECPrivateKey privateKey) {
        this.publicKey = publicKey;
        this.privateKey = privateKey;
        this.encodedPublicKey = P256.encodeBase64Url(P256.encode(publicKey));
    }

    /**
     * 환경 변수의 두 값을 읽는다.
     *
     * @return 둘 다 비었으면 {@code null}(푸시를 끈다)
     * @throws IllegalArgumentException 하나만 있거나, 모양이 틀리거나, 공개 키가 비밀 키의 짝이 아니면
     */
    static VapidKeys parse(String publicKey, String privateKey) {
        boolean noPublic = publicKey == null || publicKey.isBlank();
        boolean noPrivate = privateKey == null || privateKey.isBlank();
        if (noPublic && noPrivate) {
            return null;
        }
        if (noPublic || noPrivate) {
            throw new IllegalArgumentException("VAPID_PUBLIC_KEY와 VAPID_PRIVATE_KEY는 둘 다 넣거나 둘 다 비운다."
                    + " 지금은 " + (noPublic ? "VAPID_PUBLIC_KEY" : "VAPID_PRIVATE_KEY") + "만 비었다.");
        }
        ECPublicKey pub;
        try {
            pub = P256.publicKey(P256.decodeBase64Url(publicKey.strip()));
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("VAPID_PUBLIC_KEY가 P-256 공개 키(65바이트, base64url)가 아니다.");
        }
        ECPrivateKey priv;
        try {
            priv = P256.privateKey(P256.decodeBase64Url(privateKey.strip()));
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("VAPID_PRIVATE_KEY가 P-256 비밀 키(32바이트, base64url)가 아니다.");
        }
        VapidKeys keys = new VapidKeys(pub, priv);
        if (!keys.isPair()) {
            throw new IllegalArgumentException("VAPID_PUBLIC_KEY가 VAPID_PRIVATE_KEY의 짝이 아니다.");
        }
        return keys;
    }

    /** 공개 키. 끝의 {@code =} 없는 base64url이다. 브라우저가 구독할 때 {@code applicationServerKey}로 쓴다. */
    String publicKey() {
        return encodedPublicKey;
    }

    ECPublicKey ecPublicKey() {
        return publicKey;
    }

    /** 푸시 요청의 {@code Authorization} 머리글. {@code vapid t={JWT}, k={공개 키}}다. */
    String authorization(URI endpoint, String subject, Instant now) {
        return "vapid t=" + jwt(audience(endpoint), subject, now) + ", k=" + encodedPublicKey;
    }

    /**
     * ES256으로 서명한 JWT. {@code aud}는 푸시 서비스의 출처, {@code exp}는 12시간 뒤다.
     * {@code subject}가 비면 {@code sub}를 넣지 않는다.
     */
    String jwt(String audience, String subject, Instant now) {
        StringBuilder claims = new StringBuilder("{\"aud\":").append(jsonString(audience))
                .append(",\"exp\":").append(now.plus(TOKEN_LIFETIME).getEpochSecond());
        if (subject != null && !subject.isBlank()) {
            claims.append(",\"sub\":").append(jsonString(subject.strip()));
        }
        claims.append('}');
        String signingInput = P256.encodeBase64Url(JWT_HEADER.getBytes(StandardCharsets.UTF_8)) + "."
                + P256.encodeBase64Url(claims.toString().getBytes(StandardCharsets.UTF_8));
        return signingInput + "." + P256.encodeBase64Url(sign(signingInput.getBytes(StandardCharsets.US_ASCII)));
    }

    /** 푸시 주소의 출처. {@code {스킴}://{호스트}}이고, 포트는 기본 포트가 아닐 때만 붙인다. */
    static String audience(URI endpoint) {
        String scheme = endpoint.getScheme().toLowerCase(Locale.ROOT);
        String host = endpoint.getHost().toLowerCase(Locale.ROOT);
        int port = endpoint.getPort();
        boolean defaultPort = port == -1 || ("https".equals(scheme) && port == 443)
                || ("http".equals(scheme) && port == 80);
        return scheme + "://" + host + (defaultPort ? "" : ":" + port);
    }

    /** 공개 키가 비밀 키의 짝인지. 비밀 키로 서명하고 공개 키로 확인해 본다. */
    private boolean isPair() {
        byte[] message = "tripcanvas vapid key check".getBytes(StandardCharsets.US_ASCII);
        try {
            Signature verifier = Signature.getInstance(SIGNATURE_ALGORITHM);
            verifier.initVerify(publicKey);
            verifier.update(message);
            return verifier.verify(sign(message));
        } catch (GeneralSecurityException e) {
            return false;
        }
    }

    private byte[] sign(byte[] message) {
        try {
            Signature signer = Signature.getInstance(SIGNATURE_ALGORITHM);
            signer.initSign(privateKey);
            signer.update(message);
            return signer.sign();
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("VAPID 서명을 하지 못했다.", e);
        }
    }

    /** JSON 문자열. 따옴표, 역빗금, 제어 문자만 바꾼다. */
    private static String jsonString(String value) {
        StringBuilder out = new StringBuilder(value.length() + 2).append('"');
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (c == '"' || c == '\\') {
                out.append('\\').append(c);
            } else if (c < 0x20) {
                out.append(String.format("\\u%04x", (int) c));
            } else {
                out.append(c);
            }
        }
        return out.append('"').toString();
    }

    /** 키가 로그에 찍히지 않게 숨긴다. */
    @Override
    public String toString() {
        return "VapidKeys[publicKey=" + encodedPublicKey + ", privateKey=***]";
    }
}
