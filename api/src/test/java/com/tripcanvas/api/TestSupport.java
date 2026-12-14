package com.tripcanvas.api;

import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oauth2Login;

import com.jayway.jsonpath.JsonPath;
import com.nimbusds.jose.crypto.MACVerifier;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import jakarta.servlet.http.Cookie;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.OAuth2LoginRequestPostProcessor;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

/** 통합 테스트가 함께 쓰는 도우미. */
public final class TestSupport {

    /** 테스트마다 다른 카카오 회원번호를 써서 서로의 여행이 섞이지 않게 한다. */
    private static final AtomicLong KAKAO_IDS = new AtomicLong(System.nanoTime() & 0xFFFFFFFFFFFFL);

    private TestSupport() {
    }

    public static long newKakaoId() {
        return KAKAO_IDS.incrementAndGet();
    }

    /** 카카오 {@code /v2/user/me} 응답과 같은 모양의 사용자. */
    public static OAuth2User kakaoUser(long kakaoId, String nickname) {
        Map<String, Object> attributes = Map.of(
                "id", kakaoId,
                "properties", Map.of("nickname", nickname),
                "kakao_account", Map.of("profile", Map.of("nickname", nickname)));
        return new DefaultOAuth2User(AuthorityUtils.createAuthorityList("OAUTH2_USER"), attributes, "id");
    }

    public static OAuth2LoginRequestPostProcessor kakaoLogin(long kakaoId, String nickname) {
        return oauth2Login().oauth2User(kakaoUser(kakaoId, nickname));
    }

    /**
     * 화면처럼 {@code XSRF-TOKEN} 쿠키와 같은 값의 {@code X-XSRF-TOKEN} 헤더를 붙인다.
     *
     * <p>spring-security-test의 {@code csrf()}는 쓰지 않는다. 공유 컨텍스트의 CSRF 저장소를 시험용으로 바꿔 놓아서
     * 뒤에 도는 테스트가 실제 {@code XSRF-TOKEN} 쿠키를 받지 못한다.
     */
    public static RequestPostProcessor xsrf() {
        return request -> {
            String value = UUID.randomUUID().toString();
            List<Cookie> cookies = new ArrayList<>();
            if (request.getCookies() != null) {
                cookies.addAll(Arrays.asList(request.getCookies()));
            }
            cookies.add(new Cookie("XSRF-TOKEN", value));
            request.setCookies(cookies.toArray(Cookie[]::new));
            request.addHeader("X-XSRF-TOKEN", value);
            return request;
        };
    }

    public static String body(MvcTestResult result) {
        try {
            return result.getResponse().getContentAsString(StandardCharsets.UTF_8);
        } catch (java.io.UnsupportedEncodingException e) {
            throw new IllegalStateException(e);
        }
    }

    public static String read(MvcTestResult result, String path) {
        return JsonPath.read(body(result), path).toString();
    }

    public static UUID readUuid(MvcTestResult result, String path) {
        return UUID.fromString(read(result, path));
    }

    /** API 서버와 따로, 테스트 키로 서명을 확인하고 내용을 읽는다. */
    public static JWTClaimsSet verifiedClaims(String token) {
        try {
            SignedJWT jwt = SignedJWT.parse(token);
            if (!jwt.verify(new MACVerifier(ApiIntegrationTest.JWT_SECRET.getBytes(StandardCharsets.UTF_8)))) {
                throw new AssertionError("서명이 맞지 않다.");
            }
            if (!"HS256".equals(jwt.getHeader().getAlgorithm().getName())) {
                throw new AssertionError("HS256이 아니다.");
            }
            return jwt.getJWTClaimsSet();
        } catch (Exception e) {
            throw new AssertionError("토큰을 읽지 못했다: " + e.getMessage(), e);
        }
    }
}
