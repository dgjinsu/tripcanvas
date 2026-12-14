package com.tripcanvas.api.auth;

import static com.tripcanvas.api.TestSupport.kakaoLogin;
import static com.tripcanvas.api.TestSupport.newKakaoId;
import static com.tripcanvas.api.TestSupport.xsrf;
import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.ApiIntegrationTest;
import jakarta.servlet.http.Cookie;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.web.util.UriComponentsBuilder;

/** 카카오 로그인, 세션 쿠키, CSRF, 로그아웃. */
@ApiIntegrationTest
class LoginTest {

    @Autowired
    MockMvcTester mvc;

    @LocalServerPort
    int port;

    @Test
    @DisplayName("로그인 시작: Vite 프록시가 넘긴 Host로 카카오 redirect_uri를 만든다")
    void loginStartUsesProxyHost() {
        MvcTestResult result = mvc.get().uri("/oauth2/authorization/kakao")
                .header("Host", "localhost:5173")
                .exchange();

        assertThat(result).hasStatus(HttpStatus.FOUND);
        String location = result.getResponse().getRedirectedUrl();
        var query = UriComponentsBuilder.fromUriString(location).build().getQueryParams();
        assertThat(location).startsWith("https://kauth.kakao.com/oauth/authorize?");
        assertThat(query.getFirst("client_id")).isEqualTo(ApiIntegrationTest.KAKAO_CLIENT_ID);
        assertThat(query.getFirst("response_type")).isEqualTo("code");
        assertThat(query.getFirst("scope")).isEqualTo("profile_nickname");
        assertThat(decode(query.getFirst("redirect_uri")))
                .isEqualTo("http://localhost:5173/login/oauth2/code/kakao");
    }

    @Test
    @DisplayName("세션 쿠키는 HttpOnly, SameSite=Lax다")
    void sessionCookieIsHttpOnlyAndLax() throws Exception {
        HttpResponse<Void> response = HttpClient.newBuilder()
                .followRedirects(HttpClient.Redirect.NEVER)
                .build()
                .send(HttpRequest.newBuilder(URI.create("http://localhost:" + port + "/oauth2/authorization/kakao"))
                        .GET().build(), HttpResponse.BodyHandlers.discarding());

        assertThat(response.statusCode()).isEqualTo(302);
        List<String> cookies = response.headers().allValues("Set-Cookie");
        assertThat(cookies).filteredOn(cookie -> cookie.startsWith("JSESSIONID="))
                .singleElement()
                .satisfies(cookie -> assertThat(cookie).contains("HttpOnly").containsIgnoringCase("SameSite=Lax"));
        // 실제 서버도 요청의 Host로 redirect_uri를 만든다.
        assertThat(decode(response.headers().firstValue("Location").orElseThrow()))
                .contains("redirect_uri=http://localhost:" + port + "/login/oauth2/code/kakao");
    }

    @Test
    @DisplayName("로그인이 실패하면 /?login=failed로 보낸다")
    void loginFailureRedirects() {
        MvcTestResult result = mvc.get().uri("/login/oauth2/code/kakao?code=abc&state=unknown").exchange();

        assertThat(result).hasStatus(HttpStatus.FOUND).hasRedirectedUrl("/?login=failed");
    }

    @Test
    @DisplayName("GET /api/me: 로그인하지 않았으면 401이고, XSRF-TOKEN 쿠키는 심는다")
    void meWithoutLogin() {
        MvcTestResult result = mvc.get().uri("/api/me").exchange();

        assertThat(result).hasStatus(HttpStatus.UNAUTHORIZED)
                .hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .bodyJson().extractingPath("$.code").isEqualTo("UNAUTHORIZED");
        assertXsrfCookie(result.getResponse().getCookie("XSRF-TOKEN"));
    }

    @Test
    @DisplayName("GET /api/me: 카카오 닉네임을 돌려주고 XSRF-TOKEN 쿠키를 심는다")
    void meWithLogin() {
        MvcTestResult result = mvc.get().uri("/api/me").with(kakaoLogin(newKakaoId(), "진수")).exchange();

        assertThat(result).hasStatusOk().bodyJson().extractingPath("$.nickname").isEqualTo("진수");
        assertXsrfCookie(result.getResponse().getCookie("XSRF-TOKEN"));
    }

    @Test
    @DisplayName("화면처럼 XSRF-TOKEN 쿠키 값을 X-XSRF-TOKEN 헤더로 보내면 POST가 통과한다")
    void spaCsrfFlow() {
        long kakaoId = newKakaoId();
        Cookie xsrf = mvc.get().uri("/api/me").with(kakaoLogin(kakaoId, "진수")).exchange()
                .getResponse().getCookie("XSRF-TOKEN");

        MvcTestResult withHeader = mvc.post().uri("/api/trips")
                .with(kakaoLogin(kakaoId, "진수"))
                .cookie(xsrf)
                .header("X-XSRF-TOKEN", xsrf.getValue())
                .contentType(MediaType.APPLICATION_JSON)
                .content(tripJson())
                .exchange();
        assertThat(withHeader).hasStatus(HttpStatus.CREATED);

        MvcTestResult withoutHeader = mvc.post().uri("/api/trips")
                .with(kakaoLogin(kakaoId, "진수"))
                .cookie(xsrf)
                .contentType(MediaType.APPLICATION_JSON)
                .content(tripJson())
                .exchange();
        assertThat(withoutHeader).hasStatus(HttpStatus.FORBIDDEN)
                .bodyJson().extractingPath("$.code").isEqualTo("FORBIDDEN");
    }

    @Test
    @DisplayName("POST /api/logout: 세션을 끝내고 204")
    void logout() {
        MvcTestResult result = mvc.post().uri("/api/logout")
                .with(kakaoLogin(newKakaoId(), "진수"))
                .with(xsrf())
                .exchange();

        assertThat(result).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(result.getRequest().getSession(false)).satisfiesAnyOf(
                session -> assertThat(session).isNull(),
                session -> assertThat(isInvalidated(session)).isTrue());
    }

    @Test
    @DisplayName("POST /api/logout: CSRF 토큰이 없으면 403")
    void logoutNeedsCsrf() {
        MvcTestResult result = mvc.post().uri("/api/logout").with(kakaoLogin(newKakaoId(), "진수")).exchange();

        assertThat(result).hasStatus(HttpStatus.FORBIDDEN);
    }

    private static boolean isInvalidated(jakarta.servlet.http.HttpSession session) {
        return session instanceof org.springframework.mock.web.MockHttpSession mock && mock.isInvalid();
    }

    private static void assertXsrfCookie(Cookie cookie) {
        assertThat(cookie).isNotNull();
        assertThat(cookie.getValue()).isNotBlank();
        // 화면의 스크립트가 읽어야 한다.
        assertThat(cookie.isHttpOnly()).isFalse();
        assertThat(cookie.getPath()).isEqualTo("/");
    }

    private static String tripJson() {
        return """
                {"title": "부산 2박 3일", "startDate": "2027-03-14", "endDate": "2027-03-16", "region": "부산"}
                """;
    }

    private static String decode(String value) {
        return java.net.URLDecoder.decode(value, java.nio.charset.StandardCharsets.UTF_8);
    }
}
