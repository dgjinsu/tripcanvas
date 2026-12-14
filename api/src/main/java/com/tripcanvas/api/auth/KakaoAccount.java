package com.tripcanvas.api.auth;

import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import java.util.Map;
import org.springframework.security.oauth2.core.user.OAuth2User;

/**
 * 카카오로 로그인한 사람. 세션에 든 카카오 사용자 정보({@code /v2/user/me} 응답)에서 꺼낸다.
 *
 * @param id 카카오 회원번호. 사람을 알아보는 값이다.
 * @param nickname 카카오 닉네임. 앞뒤 공백을 지우고 30자까지 자른다.
 */
public record KakaoAccount(long id, String nickname) {

    static final int NICKNAME_MAX = 30;

    /** 카카오가 닉네임을 주지 않았을 때 쓴다. 동의 항목에 닉네임이 있어서 보통은 쓰지 않는다. */
    static final String FALLBACK_NICKNAME = "만든 사람";

    public static KakaoAccount from(OAuth2User user) {
        if (user == null) {
            throw new ApiException(ErrorCode.UNAUTHORIZED, "카카오로 로그인해야 한다.");
        }
        Object id = user.getAttribute("id");
        long kakaoId;
        if (id instanceof Number number) {
            kakaoId = number.longValue();
        } else if (id instanceof String text && !text.isBlank()) {
            kakaoId = Long.parseLong(text.strip());
        } else {
            throw new ApiException(ErrorCode.UNAUTHORIZED, "카카오 회원번호가 없다.");
        }
        return new KakaoAccount(kakaoId, nickname(user));
    }

    /** {@code kakao_account.profile.nickname}을 먼저 보고, 없으면 {@code properties.nickname}을 본다. */
    private static String nickname(OAuth2User user) {
        String nickname = null;
        if (user.getAttribute("kakao_account") instanceof Map<?, ?> account
                && account.get("profile") instanceof Map<?, ?> profile
                && profile.get("nickname") instanceof String value) {
            nickname = value;
        }
        if (isBlank(nickname)
                && user.getAttribute("properties") instanceof Map<?, ?> properties
                && properties.get("nickname") instanceof String value) {
            nickname = value;
        }
        if (isBlank(nickname)) {
            return FALLBACK_NICKNAME;
        }
        String stripped = nickname.strip();
        if (stripped.codePointCount(0, stripped.length()) <= NICKNAME_MAX) {
            return stripped;
        }
        return stripped.substring(0, stripped.offsetByCodePoints(0, NICKNAME_MAX));
    }

    private static boolean isBlank(String value) {
        return value == null || value.isBlank();
    }
}
