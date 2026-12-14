package com.tripcanvas.api.invite;

import java.security.SecureRandom;
import java.util.Base64;

/** 초대 코드: 무작위 32바이트를 base64url(패딩 없음)로 쓴 43자(결정 0014). */
public final class InviteCodes {

    static final int BYTES = 32;

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Base64.Encoder ENCODER = Base64.getUrlEncoder().withoutPadding();

    private InviteCodes() {
    }

    public static String generate() {
        byte[] bytes = new byte[BYTES];
        RANDOM.nextBytes(bytes);
        return ENCODER.encodeToString(bytes);
    }
}
