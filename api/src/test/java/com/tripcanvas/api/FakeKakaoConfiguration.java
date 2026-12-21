package com.tripcanvas.api;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.security.oauth2.client.endpoint.OAuth2AccessTokenResponseClient;
import org.springframework.security.oauth2.client.endpoint.OAuth2AuthorizationCodeGrantRequest;
import org.springframework.security.oauth2.client.userinfo.OAuth2UserRequest;
import org.springframework.security.oauth2.client.userinfo.OAuth2UserService;
import org.springframework.security.oauth2.core.OAuth2AccessToken;
import org.springframework.security.oauth2.core.endpoint.OAuth2AccessTokenResponse;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.test.context.DynamicPropertyRegistrar;

/**
 * 카카오 서버를 흉내 낸다.
 *
 * <p><b>로그인:</b> 토큰 발급과 사용자 정보 조회를 바꿔 끼운다. 실제 서버 포트로 카카오 로그인을 끝까지 돌릴 때 쓴다.
 * {@code /login/oauth2/code/kakao?code={카카오 회원번호}&state=...}로 돌아오면 그 회원번호, 닉네임 "진수"로 로그인한다.
 * 로그인 시작, state 확인, 세션 고정 보호, 성공 뒤 이동은 실제 코드가 그대로 돈다.
 *
 * <p><b>로컬 API와 연결 끊기:</b> 장소 검색, 주소 찾기, 탈퇴한 사람의 연결 끊기는 {@link FakeKakaoLocalServer}로
 * 실제 HTTP를 주고받는다. {@code tripcanvas.kakao.local.base-url}과 {@code tripcanvas.kakao.unlink.base-url}을
 * 그 서버 주소로 바꾼다. 해외 장소 검색({@code tripcanvas.photon.base-url}), 한국어 해외 검색
 * ({@code tripcanvas.nominatim.base-url}), 가계부 환율({@code tripcanvas.exchange-rate.base-url})도 같은 서버다.
 */
@TestConfiguration(proxyBeanMethods = false)
public class FakeKakaoConfiguration {

    public static final String NICKNAME = "진수";

    private static final String TOKEN_PREFIX = "fake-kakao-access-token-";

    @Bean(destroyMethod = "close")
    FakeKakaoLocalServer fakeKakaoLocalServer() {
        return FakeKakaoLocalServer.start();
    }

    @Bean
    DynamicPropertyRegistrar fakeKakaoLocalBaseUrl(FakeKakaoLocalServer server) {
        return registry -> {
            registry.add("tripcanvas.kakao.local.base-url", server::baseUrl);
            registry.add("tripcanvas.kakao.unlink.base-url", server::baseUrl);
            registry.add("tripcanvas.photon.base-url", server::baseUrl);
            registry.add("tripcanvas.exchange-rate.base-url", server::baseUrl);
            registry.add("tripcanvas.nominatim.base-url", server::baseUrl);
        };
    }

    @Bean
    OAuth2AccessTokenResponseClient<OAuth2AuthorizationCodeGrantRequest> fakeKakaoTokenClient() {
        return request -> {
            String code = request.getAuthorizationExchange().getAuthorizationResponse().getCode();
            return OAuth2AccessTokenResponse.withToken(TOKEN_PREFIX + Long.parseLong(code))
                    .tokenType(OAuth2AccessToken.TokenType.BEARER)
                    .expiresIn(3600)
                    .build();
        };
    }

    @Bean
    OAuth2UserService<OAuth2UserRequest, OAuth2User> fakeKakaoUserService() {
        return request -> {
            String token = request.getAccessToken().getTokenValue();
            long kakaoId = Long.parseLong(token.substring(TOKEN_PREFIX.length()));
            return TestSupport.kakaoUser(kakaoId, NICKNAME);
        };
    }
}
