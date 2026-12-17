package com.tripcanvas.api.auth;

import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.net.InetAddress;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.core.AuthorizationGrantType;

/** 가짜 카카오 로그인은 이 컴퓨터 안에서만 요청을 받는 서버에서만 된다(결정 0052). */
class KakaoLoginAddressCheckTest {

    private static final String AUTHORIZE = "https://kauth.kakao.com/oauth/authorize";
    private static final String TOKEN = "https://kauth.kakao.com/oauth/token";
    private static final String USER = "https://kapi.kakao.com/v2/user/me";
    private static final String FAKE = "http://127.0.0.1:8194/fake";

    @Test
    @DisplayName("진짜 카카오 주소면 어디서 요청을 받든 뜬다")
    void realKakao() {
        assertThatCode(() -> KakaoLoginAddressCheck.check(kakao(AUTHORIZE, TOKEN, USER), null))
                .doesNotThrowAnyException();
    }

    @Test
    @DisplayName("server.address가 loopback이면 같은 컴퓨터의 가짜 카카오를 쓴다")
    void fakeOnLoopback() {
        assertThatCode(() -> KakaoLoginAddressCheck.check(kakao(FAKE, FAKE, FAKE), address("127.0.0.1")))
                .doesNotThrowAnyException();
    }

    @Test
    @DisplayName("운영처럼 바깥 요청을 받으면 세 주소 가운데 하나만 가짜여도 뜨지 않는다")
    void fakeOnPublicServer() {
        for (ClientRegistration fake : new ClientRegistration[] {
                kakao(FAKE, TOKEN, USER), kakao(AUTHORIZE, FAKE, USER), kakao(AUTHORIZE, TOKEN, FAKE)}) {
            assertRejected(fake, null);
            assertRejected(fake, address("0.0.0.0"));
            assertRejected(fake, address("10.0.0.5"));
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "http://kauth.kakao.com/oauth/token",
            "https://kauth.kakao.com.evil.example/oauth/token",
            "https://evilkakao.com/oauth/token",
            "https://kauth.kakao.com@evil.example/oauth/token",
            "http://127.0.0.1.evil.example/oauth/token",
            "http://192.168.0.10:8194/oauth/token",
    })
    @DisplayName("카카오도 이 컴퓨터도 아닌 주소는 loopback 서버에서도 막는다")
    void elsewhere(String token) {
        assertRejected(kakao(AUTHORIZE, token, USER), address("127.0.0.1"));
    }

    private static void assertRejected(ClientRegistration kakao, InetAddress serverAddress) {
        assertThatThrownBy(() -> KakaoLoginAddressCheck.check(kakao, serverAddress))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("카카오 로그인 주소");
    }

    private static InetAddress address(String literal) {
        try {
            return InetAddress.getByName(literal);
        } catch (java.net.UnknownHostException e) {
            throw new IllegalArgumentException(e);
        }
    }

    private static ClientRegistration kakao(String authorize, String token, String user) {
        return ClientRegistration.withRegistrationId("kakao")
                .clientId("test")
                .authorizationGrantType(AuthorizationGrantType.AUTHORIZATION_CODE)
                .redirectUri("{baseUrl}/login/oauth2/code/{registrationId}")
                .authorizationUri(authorize)
                .tokenUri(token)
                .userInfoUri(user)
                .userNameAttributeName("id")
                .build();
    }
}
