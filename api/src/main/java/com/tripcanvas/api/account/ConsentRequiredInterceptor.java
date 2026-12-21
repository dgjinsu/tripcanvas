package com.tripcanvas.api.account;

import com.tripcanvas.api.auth.KakaoAccount;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.Arrays;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.stereotype.Component;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;

/**
 * 약관에 동의하기 전에는 카카오 계정 API를 막는다(결정 0093). 403 {@code CONSENT_REQUIRED}다.
 *
 * <p>카카오 계정 API는 컨트롤러 메서드가 {@link OAuth2User}를 받는 것이다. 새로 만들어도 저절로 막힌다.
 * 동의하기 전에도 불러야 하는 것만 {@link AllowedBeforeConsent}를 붙인다.
 *
 * <p>초대 API와 여행 기록 보기는 {@link OAuth2User}를 받지 않아서 로그인 세션이 실려 와도 막지 않는다.
 * 참여자 토큰 API도 막지 않는다. 초대받은 사람은 카카오 계정이 없다.
 */
@Component
class ConsentRequiredInterceptor implements HandlerInterceptor {

    private final TermsConsents consents;

    ConsentRequiredInterceptor(TermsConsents consents) {
        this.consents = consents;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (!(handler instanceof HandlerMethod method) || !usesKakaoAccount(method)
                || method.hasMethodAnnotation(AllowedBeforeConsent.class)) {
            return true;
        }
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null || !(authentication.getPrincipal() instanceof OAuth2User user)) {
            // 로그인하지 않았으면 컨트롤러가 401로 끝낸다.
            return true;
        }
        if (!consents.isCurrent(KakaoAccount.from(user).id())) {
            throw new ApiException(ErrorCode.CONSENT_REQUIRED, "이용약관과 개인정보 처리방침에 동의해야 한다.");
        }
        return true;
    }

    private static boolean usesKakaoAccount(HandlerMethod method) {
        return Arrays.stream(method.getMethodParameters())
                .anyMatch(parameter -> OAuth2User.class.isAssignableFrom(parameter.getParameterType()));
    }
}
