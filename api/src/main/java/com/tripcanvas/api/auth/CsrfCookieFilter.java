package com.tripcanvas.api.auth;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * CSRF 토큰을 미리 꺼내 {@code XSRF-TOKEN} 쿠키가 응답에 실리게 한다.
 *
 * <p>Spring Security는 토큰을 쓸 때까지 쿠키를 만들지 않는다. 화면은 {@code GET /api/me}만 불러도
 * 쿠키를 받아야 하므로 요청마다 꺼낸다. 로그인하지 않아 401이 나도 쿠키는 실린다.
 */
final class CsrfCookieFilter extends OncePerRequestFilter {

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response,
            FilterChain filterChain) throws ServletException, IOException {
        if (request.getAttribute(CsrfToken.class.getName()) instanceof CsrfToken token) {
            token.getToken();
        }
        filterChain.doFilter(request, response);
    }
}
