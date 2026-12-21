package com.tripcanvas.api.auth;

import static com.tripcanvas.api.TestSupport.newKakaoId;
import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.FakeKakaoConfiguration;
import com.tripcanvas.api.account.LegalVersions;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.web.util.UriComponentsBuilder;

/**
 * 실제 서버 포트에서 브라우저처럼 보낸다. 브라우저는 같은 출처 요청마다 세션 쿠키를 싣는다.
 * 그래서 참여자 토큰(Bearer) 요청에도 로그인 세션 쿠키가 같이 온다.
 */
@ApiIntegrationTest
class BrowserSessionTest {

    private final HttpClient client = HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    @LocalServerPort
    int port;

    @Test
    @DisplayName("카카오 로그인을 끝까지 돌리면 세션 ID가 바뀌고, 새 세션으로 GET /api/me가 200이다")
    void loginRotatesSession() throws Exception {
        HttpResponse<Void> start = client.send(get("/oauth2/authorization/kakao").build(), discarding());
        String beforeLogin = sessionCookie(start).orElseThrow();

        String afterLogin = login(newKakaoId());

        // 세션 체인의 로그인 때 세션 고정 보호는 그대로다.
        assertThat(afterLogin).isNotEqualTo(beforeLogin);
        HttpResponse<String> me = client.send(get("/api/me").header("Cookie", afterLogin).build(), ofString());
        assertThat(me.statusCode()).isEqualTo(200);
        assertThat((String) JsonPath.read(me.body(), "$.nickname")).isEqualTo(FakeKakaoConfiguration.NICKNAME);
        // 처음 로그인한 사람이라 약관에 동의해야 한다(결정 0093).
        assertThat((Boolean) JsonPath.read(me.body(), "$.consentRequired")).isTrue();
    }

    @Test
    @DisplayName("로그인 쿠키가 실린 Bearer 요청은 세션 ID를 바꾸지 않고, 그 뒤에도 같은 쿠키로 GET /api/me가 200이다")
    void bearerRequestKeepsLoginSession() throws Exception {
        Owner owner = loginAndCreateTrip();

        for (String path : List.of("/api/trips/" + owner.tripId(), "/api/trips/" + owner.tripId() + "/participants")) {
            HttpResponse<String> response = client.send(owner.bearer(path), ofString());
            assertThat(response.statusCode()).as(path).isEqualTo(200);
            assertThat(sessionCookie(response)).as(path).isEmpty();
        }

        HttpResponse<String> me = client.send(owner.session("/api/me"), ofString());
        assertThat(me.statusCode()).isEqualTo(200);
        assertThat(sessionCookie(me)).isEmpty();
    }

    @Test
    @DisplayName("여행 화면처럼 Bearer 요청과 세션 요청을 동시에 여러 번 보내도 모두 200이다")
    void concurrentBearerAndSessionRequests() throws Exception {
        Owner owner = loginAndCreateTrip();
        List<HttpRequest> screen = List.of(
                owner.bearer("/api/trips/" + owner.tripId()),
                owner.bearer("/api/trips/" + owner.tripId() + "/participants"),
                owner.session("/api/trips/" + owner.tripId() + "/invites"),
                owner.session("/api/me"));

        List<CompletableFuture<HttpResponse<String>>> sent = new ArrayList<>();
        for (int round = 0; round < 10; round++) {
            for (HttpRequest request : screen) {
                sent.add(client.sendAsync(request, ofString()));
            }
        }
        CompletableFuture.allOf(sent.toArray(CompletableFuture[]::new)).join();

        assertThat(sent).hasSize(40).allSatisfy(future -> {
            HttpResponse<String> response = future.join();
            assertThat(response.statusCode()).as(response.uri().getPath()).isEqualTo(200);
            assertThat(sessionCookie(response)).as(response.uri().getPath()).isEmpty();
        });
        assertThat(client.send(owner.session("/api/me"), ofString()).statusCode()).isEqualTo(200);
    }

    /** 로그인한 만든 사람의 세션 쿠키와, 그 사람이 만든 여행의 참여자 토큰. */
    private record Owner(String sessionCookie, UUID tripId, String participantToken, int port) {

        HttpRequest session(String path) {
            return HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                    .header("Cookie", sessionCookie)
                    .GET().build();
        }

        /** 브라우저처럼 세션 쿠키도 함께 싣는다. */
        HttpRequest bearer(String path) {
            return HttpRequest.newBuilder(URI.create("http://localhost:" + port + path))
                    .header("Cookie", sessionCookie)
                    .header("Authorization", "Bearer " + participantToken)
                    .GET().build();
        }
    }

    /** 화면처럼 처음 로그인하고, 약관에 동의하고, 여행을 만든다. */
    private Owner loginAndCreateTrip() throws Exception {
        String session = login(newKakaoId());
        String xsrf = UUID.randomUUID().toString();
        HttpResponse<String> agreed = client.send(HttpRequest.newBuilder(uri("/api/me/consent"))
                .header("Cookie", session + "; XSRF-TOKEN=" + xsrf)
                .header("X-XSRF-TOKEN", xsrf)
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString("""
                        {"termsVersion": "%s", "privacyVersion": "%s"}
                        """.formatted(LegalVersions.TERMS, LegalVersions.PRIVACY)))
                .build(), ofString());
        assertThat(agreed.statusCode()).isEqualTo(200);
        assertThat(sessionCookie(agreed)).isEmpty();
        HttpResponse<String> created = client.send(HttpRequest.newBuilder(uri("/api/trips"))
                .header("Cookie", session + "; XSRF-TOKEN=" + xsrf)
                .header("X-XSRF-TOKEN", xsrf)
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString("""
                        {"title": "부산 2박 3일", "startDate": "2027-03-14", "endDate": "2027-03-16", "region": "부산"}
                        """))
                .build(), ofString());
        assertThat(created.statusCode()).isEqualTo(201);
        return new Owner(session,
                UUID.fromString(JsonPath.read(created.body(), "$.trip.id")),
                JsonPath.read(created.body(), "$.participantToken"),
                port);
    }

    /** 로그인 시작부터 카카오가 돌려보내는 주소까지 실제로 돈다. 로그인한 세션 쿠키({@code JSESSIONID=...})를 돌려준다. */
    private String login(long kakaoId) throws Exception {
        HttpResponse<Void> start = client.send(get("/oauth2/authorization/kakao").build(), discarding());
        assertThat(start.statusCode()).isEqualTo(302);
        String state = UriComponentsBuilder.fromUriString(start.headers().firstValue("Location").orElseThrow())
                .build().getQueryParams().getFirst("state");

        HttpResponse<Void> callback = client.send(get("/login/oauth2/code/kakao?code=" + kakaoId + "&state=" + state)
                .header("Cookie", sessionCookie(start).orElseThrow())
                .build(), discarding());
        assertThat(callback.statusCode()).isEqualTo(302);
        assertThat(URI.create(callback.headers().firstValue("Location").orElseThrow()))
                .satisfies(location -> assertThat(location.getPath()).isEqualTo("/"))
                .satisfies(location -> assertThat(location.getQuery()).isNull());
        return sessionCookie(callback).orElseThrow();
    }

    private HttpRequest.Builder get(String path) {
        return HttpRequest.newBuilder(uri(path)).GET();
    }

    private URI uri(String path) {
        return URI.create("http://localhost:" + port + path);
    }

    /** 응답이 심은 {@code JSESSIONID=...}. 없으면 비어 있다. */
    private static Optional<String> sessionCookie(HttpResponse<?> response) {
        return response.headers().allValues("Set-Cookie").stream()
                .filter(cookie -> cookie.startsWith("JSESSIONID="))
                .map(cookie -> cookie.split(";", 2)[0])
                .findFirst();
    }

    private static HttpResponse.BodyHandler<Void> discarding() {
        return HttpResponse.BodyHandlers.discarding();
    }

    private static HttpResponse.BodyHandler<String> ofString() {
        return HttpResponse.BodyHandlers.ofString();
    }
}
