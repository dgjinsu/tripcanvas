package com.tripcanvas.api.auth;

import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

/** 로그인한 사람. 로그아웃은 {@code SecurityConfig}의 {@code POST /api/logout}이 맡는다. */
@RestController
class MeController {

    record MeResponse(String nickname) {
    }

    @GetMapping("/api/me")
    MeResponse me(@AuthenticationPrincipal OAuth2User user) {
        return new MeResponse(KakaoAccount.from(user).nickname());
    }
}
