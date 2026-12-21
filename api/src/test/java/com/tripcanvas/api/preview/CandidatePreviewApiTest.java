package com.tripcanvas.api.preview;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.FakeSiteServer;
import com.tripcanvas.api.FakeSitesConfiguration.FakeDns;
import com.tripcanvas.api.FakeSitesConfiguration.InternalSite;
import com.tripcanvas.api.FakeSitesConfiguration.PublicSite;
import com.tripcanvas.api.TestSupport;
import com.tripcanvas.api.TestTrips;
import com.tripcanvas.api.TestTrips.Member;
import com.tripcanvas.api.invite.InviteRole;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/**
 * {@code POST /api/trips/{id}/candidates/preview}. 남의 사이트는 {@code FakeSitesConfiguration}이 흉내 낸다.
 *
 * <p>공용 사이트는 127.0.0.2의 가짜 서버이고 {@code *.site.test}로 부른다. 내부망 서버(127.0.0.1)에 요청이 하나라도 가면
 * 차단이 뚫린 것이다. 테스트마다 경로를 새로 지어 캐시가 섞이지 않게 한다.
 */
@ApiIntegrationTest
class CandidatePreviewApiTest {

    private static final String HOTEL = "hotel.site.test";

    @Autowired
    MockMvcTester mvc;

    @Autowired
    TestTrips trips;

    @Autowired
    PublicSite publicSite;

    @Autowired
    InternalSite internalSite;

    @Autowired
    FakeDns dns;

    @Autowired
    JdbcClient jdbc;

    private FakeSiteServer site;
    private FakeSiteServer internal;
    private UUID tripId;
    private String token;
    private String prefix;

    @BeforeEach
    void setUp() {
        site = publicSite.server;
        internal = internalSite.server;
        site.reset();
        internal.reset();
        dns.clearLookups();
        dns.put(HOTEL, "127.0.0.2");
        dns.put("internal.site.test", "127.0.0.1");
        dns.put("mixed.site.test", "127.0.0.2", "10.0.0.1");
        dns.put("metadata.site.test", "169.254.169.254");
        Member member = trips.newMember(InviteRole.EDIT);
        tripId = member.tripId();
        token = member.token();
        prefix = "/" + UUID.randomUUID();
    }

    @AfterEach
    void tearDown() {
        site.reset();
        internal.reset();
    }

    // --- 읽기 ---

    @Test
    @DisplayName("링크의 제목·설명·사진을 읽고, 이름 줄과 섞어 붙여 넣은 순서대로 돌려준다")
    void readsOpenGraph() {
        site.html(prefix + "/room", """
                <html><head>
                  <meta property="og:title" content="해운대 오션뷰 호텔">
                  <meta property="og:description" content="바다가 보이는 방">
                  <meta property="og:image" content="/img/main.jpg">
                </head><body>본문</body></html>
                """);
        String link = siteUrl("/room") + "#photos";

        MvcTestResult result = preview(token, "- 국제시장\n  " + link + "  \n\n감천문화마을");

        assertThat(result).hasStatusOk();
        assertThat(result).bodyJson().isStrictlyEqualTo("""
                {"candidates": [
                  {"kind": "NAME", "line": "- 국제시장", "name": "국제시장", "url": null, "kakaoPlaceId": null,
                   "status": null, "title": null, "description": null, "imageUrl": null},
                  {"kind": "LINK", "line": "%1$s", "name": null, "url": "%1$s", "kakaoPlaceId": null,
                   "status": "OK", "title": "해운대 오션뷰 호텔", "description": "바다가 보이는 방",
                   "imageUrl": "%2$s"},
                  {"kind": "NAME", "line": "감천문화마을", "name": "감천문화마을", "url": null, "kakaoPlaceId": null,
                   "status": null, "title": null, "description": null, "imageUrl": null}
                ]}
                """.formatted(link, "http://" + HOTEL + ":" + site.port() + "/img/main.jpg"));
        assertThat(site.requests()).singleElement().satisfies(request -> {
            assertThat(request.method()).isEqualTo("GET");
            assertThat(request.path()).isEqualTo(prefix + "/room");
            assertThat(request.host()).isEqualTo(HOTEL + ":" + site.port());
            assertThat(request.userAgent()).contains("TripCanvasLinkPreview");
        });
        assertThat(internal.requests()).isEmpty();
    }

    @Test
    @DisplayName("같은 링크는 하루 동안 캐시에서 꺼내고 다시 읽지 않는다. 대소문자·조각만 다른 링크도 같은 링크다")
    void cachesForOneDay() {
        site.html(prefix + "/cached", "<meta property=\"og:title\" content=\"캐시할 페이지\">");

        assertThat(title(preview(token, siteUrl("/cached")))).isEqualTo("캐시할 페이지");
        site.html(prefix + "/cached", "<meta property=\"og:title\" content=\"바뀐 페이지\">");
        String sameLink = "HTTP://HOTEL.SITE.TEST:" + site.port() + prefix + "/cached#again";
        assertThat(title(preview(token, sameLink))).isEqualTo("캐시할 페이지");
        // 다른 여행의 사람이 붙여 넣어도 같은 캐시를 쓴다.
        Member other = trips.newMember(InviteRole.EDIT);
        assertThat(title(post(other.token(), other.tripId()).content(json(siteUrl("/cached"))).exchange()))
                .isEqualTo("캐시할 페이지");
        assertThat(site.requests()).hasSize(1);

        // 하루가 지나면 다시 읽는다.
        jdbc.sql("update link_preview set fetched_at = :old where url = :url")
                .param("old", Timestamp.from(Instant.now().minus(Duration.ofHours(25))))
                .param("url", siteUrl("/cached"))
                .update();
        assertThat(title(preview(token, siteUrl("/cached")))).isEqualTo("바뀐 페이지");
        assertThat(site.requests()).hasSize(2);
    }

    @Test
    @DisplayName("같은 글에 같은 링크가 두 번 나오면 한 번만 읽는다")
    void readsDuplicateOnce() {
        site.html(prefix + "/dup", "<title>한 번</title>");

        MvcTestResult result = preview(token, siteUrl("/dup") + "\n" + siteUrl("/dup") + "#x");

        assertThat(result).hasStatusOk();
        assertThat(JsonPath.<List<String>>read(TestSupport.body(result), "$.candidates[*].title"))
                .containsExactly("한 번", "한 번");
        assertThat(site.requests()).hasSize(1);
    }

    @Test
    @DisplayName("Open Graph가 없는 HTML도 읽은 것이다. title만 채운다")
    void pageWithoutOpenGraph() {
        site.html(prefix + "/plain", "<html><head><title>그냥 페이지</title></head></html>");

        MvcTestResult result = preview(token, siteUrl("/plain"));

        assertThat(result).bodyJson().isStrictlyEqualTo("""
                {"candidates": [
                  {"kind": "LINK", "line": "%1$s", "name": null, "url": "%1$s", "kakaoPlaceId": null,
                   "status": "OK", "title": "그냥 페이지", "description": null, "imageUrl": null}
                ]}
                """.formatted(siteUrl("/plain")));
    }

    @Test
    @DisplayName("헤더의 문자셋(EUC-KR)으로 읽는다")
    void readsHeaderCharset() {
        Charset eucKr = Charset.forName("EUC-KR");
        site.reply(prefix + "/euckr", 200, Map.of("Content-Type", "text/html; charset=EUC-KR"),
                "<meta property=\"og:title\" content=\"자갈치 시장\">".getBytes(eucKr));

        assertThat(title(preview(token, siteUrl("/euckr")))).isEqualTo("자갈치 시장");
    }

    @Test
    @DisplayName("본문이 커도 앞 1MiB만 읽고 끊는다")
    void readsOnlyHeadOfLargeBody() {
        byte[] head = "<html><head><meta property=\"og:title\" content=\"큰 페이지\"></head><body>"
                .getBytes(StandardCharsets.UTF_8);
        byte[] body = new byte[8 * 1024 * 1024];
        Arrays.fill(body, (byte) 'a');
        System.arraycopy(head, 0, body, 0, head.length);
        site.reply(prefix + "/large", 200, Map.of("Content-Type", "text/html; charset=UTF-8"), body);

        assertThat(title(preview(token, siteUrl("/large")))).isEqualTo("큰 페이지");
    }

    // --- 실패 ---

    @Test
    @DisplayName("2xx가 아니거나 HTML이 아니면 FAILED이고, 실패는 캐시하지 않아 다음에 다시 읽는다")
    void failuresAreNotCached() {
        site.reply(prefix + "/error", 500, Map.of("Content-Type", "text/html"), "<title>오류</title>".getBytes());
        site.reply(prefix + "/image", 200, Map.of("Content-Type", "image/jpeg"), new byte[] {1, 2, 3});

        MvcTestResult result = preview(token, siteUrl("/error") + "\n" + siteUrl("/image") + "\n" + siteUrl("/none"));

        assertThat(statuses(result)).containsExactly("FAILED", "FAILED", "FAILED");
        assertThat(JsonPath.<List<Object>>read(TestSupport.body(result), "$.candidates[*].title"))
                .containsOnlyNulls();

        site.html(prefix + "/error", "<title>고쳤다</title>");
        assertThat(title(preview(token, siteUrl("/error")))).isEqualTo("고쳤다");
        assertThat(site.requests().stream().filter(r -> r.path().equals(prefix + "/error"))).hasSize(2);
    }

    @Test
    @DisplayName("3초 안에 못 읽으면 FAILED이고 링크만 남긴다. 다른 줄은 그대로 돌려준다")
    void timesOutAfterThreeSeconds() {
        site.hang(prefix + "/slow");
        site.html(prefix + "/fast", "<title>빠른 페이지</title>");

        long started = System.nanoTime();
        MvcTestResult result = preview(token, siteUrl("/slow") + "\n" + siteUrl("/fast") + "\n해운대");
        Duration elapsed = Duration.ofNanos(System.nanoTime() - started);

        assertThat(result).hasStatusOk();
        assertThat(statuses(result)).containsExactly("FAILED", "OK", null);
        assertThat(JsonPath.<String>read(TestSupport.body(result), "$.candidates[0].url")).isEqualTo(siteUrl("/slow"));
        assertThat(elapsed).isBetween(Duration.ofMillis(2900), Duration.ofSeconds(5));
        Integer cached = jdbc.sql("select count(*) from link_preview where url = :url")
                .param("url", siteUrl("/slow")).query(Integer.class).single();
        assertThat(cached).isZero();
    }

    @Test
    @DisplayName("리다이렉트를 따라가 마지막 페이지를 읽는다. 상대 사진 주소는 마지막 주소 기준이다. 5번을 넘으면 FAILED다")
    void followsRedirects() {
        site.redirect(prefix + "/short", 301, "http://" + HOTEL + ":" + site.port() + prefix + "/middle");
        site.redirect(prefix + "/middle", 302, "final/page");
        site.html(prefix + "/final/page", "<meta property=\"og:title\" content=\"도착\"><meta property=\"og:image\" content=\"cover.png\">");
        for (int i = 0; i < 6; i++) {
            site.redirect(prefix + "/loop" + i, 307, prefix + "/loop" + (i + 1));
        }
        site.html(prefix + "/loop6", "<title>너무 멀다</title>");

        MvcTestResult result = preview(token, siteUrl("/short") + "\n" + siteUrl("/loop0"));

        assertThat(statuses(result)).containsExactly("OK", "FAILED");
        assertThat(JsonPath.<String>read(TestSupport.body(result), "$.candidates[0].title")).isEqualTo("도착");
        assertThat(JsonPath.<String>read(TestSupport.body(result), "$.candidates[0].imageUrl"))
                .isEqualTo(siteUrl("/final/cover.png"));
        assertThat(site.requests().stream().map(FakeSiteServer.Request::path))
                .doesNotContain(prefix + "/loop6");
    }

    // --- 내부망 차단 ---

    @Test
    @DisplayName("내부망 주소로 바로 가는 링크는 BLOCKED이고 연결하지 않는다")
    void blocksInternalLinks() {
        int port = internal.port();
        internal.html("/", "<title>내부 관리자</title>");
        site.html("/", "<title>공용인데 내부 주소도 섞임</title>");
        List<String> links = List.of(
                "http://127.0.0.1:" + port + "/",
                "http://localhost:" + port + "/",
                "http://internal.site.test:" + port + "/",
                "http://[::1]:" + port + "/",
                "http://[::ffff:127.0.0.1]:" + port + "/",
                "http://0.0.0.0:" + port + "/",
                "http://10.0.0.1/",
                "http://192.168.0.1/",
                "http://169.254.169.254/latest/meta-data/",
                "http://metadata.site.test/latest/meta-data/",
                // 공용 주소와 내부 주소가 함께 풀리면 막는다.
                "http://mixed.site.test:" + site.port() + "/");

        MvcTestResult result = preview(token, String.join("\n", links));

        assertThat(result).hasStatusOk();
        assertThat(statuses(result)).hasSize(links.size()).containsOnly("BLOCKED");
        assertThat(JsonPath.<List<Object>>read(TestSupport.body(result), "$.candidates[*].title")).containsOnlyNulls();
        assertThat(internal.requests()).isEmpty();
        assertThat(site.requests()).isEmpty();
        Integer cached = jdbc.sql("select count(*) from link_preview where url like '%127.0.0.1%' or url like '%10.0.0.1%'")
                .query(Integer.class).single();
        assertThat(cached).isZero();
    }

    @Test
    @DisplayName("공용 사이트가 내부망으로 리다이렉트하면 BLOCKED이고 내부망에 연결하지 않는다")
    void blocksRedirectToInternal() {
        int port = internal.port();
        internal.html("/secret", "<title>비밀</title>");
        List<String> targets = List.of(
                "http://127.0.0.1:" + port + "/secret",
                "http://localhost:" + port + "/secret",
                "http://internal.site.test:" + port + "/secret",
                "http://[::1]:" + port + "/secret",
                "http://169.254.169.254/latest/meta-data/",
                "http://mixed.site.test:" + site.port() + "/secret");
        StringBuilder text = new StringBuilder();
        for (int i = 0; i < targets.size(); i++) {
            // 한 번 공용 사이트 안에서 옮긴 뒤 내부망으로 간다.
            site.redirect(prefix + "/go" + i, 302, prefix + "/hop" + i);
            site.redirect(prefix + "/hop" + i, 301, targets.get(i));
            text.append(siteUrl("/go" + i)).append('\n');
        }

        MvcTestResult result = preview(token, text.toString());

        assertThat(statuses(result)).hasSize(targets.size()).containsOnly("BLOCKED");
        assertThat(internal.requests()).isEmpty();
        assertThat(site.requests().stream().map(FakeSiteServer.Request::path))
                .allMatch(path -> path.startsWith(prefix + "/go") || path.startsWith(prefix + "/hop"));
    }

    @ParameterizedTest
    @DisplayName("IPv4를 다르게 적은 주소로도 내부망에 닿지 않는다. 바로 가든 리다이렉트로 가든 같다")
    @ValueSource(strings = {
            "2130706433",           // 127.0.0.1을 숫자 하나로
            "127.1",                // 줄여 쓴 127.0.0.1
            "127.0.1",
            "0x7f000001",           // 16진수
            "0x7f.0.0.1",
            "010.0.0.1",            // 8진수로 읽으면 8.0.0.1, 10진수로 읽으면 10.0.0.1
            "167772161",            // 10.0.0.1
            "2852039166",           // 169.254.169.254
            "127.0.0.1.",           // 끝의 점
            "%31%32%37.0.0.1",      // 퍼센트 인코딩
            "①②⑦.0.0.1",          // 정규화하면 숫자가 되는 글자
            "[::127.0.0.1]",
            "[::ffff:7f00:1]",
            "[64:ff9b::7f00:1]",    // NAT64
            "[2002:7f00:1::]",      // 6to4
            "[fe80::1]",
            "[fd00::1]",
            "[::]"})
    void blocksOddAddresses(String host) {
        String target = "http://" + host + ":" + internal.port() + "/secret";
        internal.html("/secret", "<title>비밀</title>");
        site.reply(prefix + "/to-odd", 302, Map.of("Location", target), new byte[0]);

        MvcTestResult result = preview(token, target + "\n" + siteUrl("/to-odd"));

        assertThat(result).hasStatusOk();
        // 주소로 읽지 못하면 FAILED, 내부망으로 읽으면 BLOCKED다. 어느 쪽이든 읽은 것이 없어야 한다.
        assertThat(statuses(result)).isNotEmpty().allMatch(status -> !"OK".equals(status));
        assertThat(internal.requests()).isEmpty();
    }

    @Test
    @DisplayName("DNS 답이 확인한 뒤 내부망으로 바뀌어도 내부망에 닿지 않는다. 연결마다 한 번만 묻고 그 답으로 연결한다")
    void dnsRebinding() {
        String host = "rebind-" + UUID.randomUUID() + ".site.test";
        // 첫 물음에는 공용 주소, 그다음부터는 내부 주소로 답한다.
        dns.answerOnce(host, "127.0.0.2");
        dns.put(host, "127.0.0.1");
        site.html(prefix + "/rebind", "<title>공용 페이지</title>");
        internal.html(prefix + "/rebind", "<title>비밀</title>");
        String url = "http://" + host + ":" + site.port() + prefix + "/rebind";

        assertThat(title(preview(token, url))).isEqualTo("공용 페이지");
        assertThat(dns.lookups()).containsExactly(host);

        // 리다이렉트로 포트만 바꾸면 새로 연결한다. 이번 답은 내부망이라 막는다.
        String hopHost = "hop-" + host;
        dns.answerOnce(hopHost, "127.0.0.2");
        dns.put(hopHost, "127.0.0.1");
        site.redirect(prefix + "/rebind-hop", 302,
                "http://" + hopHost + ":" + internal.port() + prefix + "/rebind");
        MvcTestResult hop = preview(token,
                "http://" + hopHost + ":" + site.port() + prefix + "/rebind-hop");
        assertThat(statuses(hop)).containsExactly("BLOCKED");
        assertThat(internal.requests()).isEmpty();
    }

    @Test
    @DisplayName("http·https가 아닌 곳으로 리다이렉트하거나 이상한 링크는 FAILED이고 연결하지 않는다")
    void rejectsOtherSchemes() {
        site.redirect(prefix + "/file", 302, "file:///etc/passwd");
        site.redirect(prefix + "/gopher", 302, "gopher://127.0.0.1:" + internal.port() + "/");

        MvcTestResult result = preview(token, String.join("\n",
                siteUrl("/file"),
                siteUrl("/gopher"),
                "https://user:pw@" + HOTEL + "/",
                "http://unknown.site.test/"));

        assertThat(statuses(result)).containsExactly("FAILED", "FAILED", "FAILED", "FAILED");
        assertThat(internal.requests()).isEmpty();
    }

    // --- 카카오맵 ---

    @Test
    @DisplayName("카카오맵 링크는 읽지 않고 링크와 장소 id만 돌려준다. DNS도 묻지 않는다")
    void kakaoMapLinksAreNotRead() {
        MvcTestResult result = preview(token, String.join("\n",
                "[카카오맵] 해운대 암소갈비집 https://place.map.kakao.com/26338954",
                "https://kko.to/AbCd123",
                "https://map.kakao.com/?itemId=8132917"));

        assertThat(result).hasStatusOk();
        assertThat(result).bodyJson().isStrictlyEqualTo("""
                {"candidates": [
                  {"kind": "KAKAO_MAP", "line": "[카카오맵] 해운대 암소갈비집 https://place.map.kakao.com/26338954",
                   "name": null, "url": "https://place.map.kakao.com/26338954", "kakaoPlaceId": "26338954",
                   "status": null, "title": null, "description": null, "imageUrl": null},
                  {"kind": "KAKAO_MAP", "line": "https://kko.to/AbCd123", "name": null, "url": "https://kko.to/AbCd123",
                   "kakaoPlaceId": null, "status": null, "title": null, "description": null, "imageUrl": null},
                  {"kind": "KAKAO_MAP", "line": "https://map.kakao.com/?itemId=8132917", "name": null,
                   "url": "https://map.kakao.com/?itemId=8132917", "kakaoPlaceId": "8132917",
                   "status": null, "title": null, "description": null, "imageUrl": null}
                ]}
                """);
        assertThat(dns.lookups()).isEmpty();
    }

    @Test
    @DisplayName("다른 링크가 카카오맵으로 리다이렉트하면 그 앞에서 멈추고 KAKAO_MAP으로 돌려준다")
    void redirectToKakaoMapStops() {
        site.redirect(prefix + "/share", 302, "https://place.map.kakao.com/m/26338954");

        MvcTestResult result = preview(token, siteUrl("/share"));

        assertThat(result).bodyJson().isStrictlyEqualTo("""
                {"candidates": [
                  {"kind": "KAKAO_MAP", "line": "%1$s", "name": null, "url": "%1$s", "kakaoPlaceId": "26338954",
                   "status": null, "title": null, "description": null, "imageUrl": null}
                ]}
                """.formatted(siteUrl("/share")));
        assertThat(dns.lookups()).doesNotContain("place.map.kakao.com");
    }

    // --- 입력과 권한 ---

    @Test
    @DisplayName("입력 규칙: 빈 글, 빠진 text, 10,000자 초과, 21개 이상, 읽을 수 없는 JSON은 400이고 아무것도 읽지 않는다")
    void validation() {
        assertValidation(preview(token, ""));
        assertValidation(preview(token, " \n\t\n "));
        assertValidation(preview(token, "-\n•"));
        assertValidation(post(token, tripId).content("{}").exchange());
        assertValidation(post(token, tripId).content("{\"text\": 3").exchange());
        assertValidation(preview(token, "가".repeat(10_001)));
        StringBuilder many = new StringBuilder();
        for (int i = 0; i < 21; i++) {
            many.append(siteUrl("/many" + i)).append('\n');
        }
        assertValidation(preview(token, many.toString()));
        assertThat(site.requests()).isEmpty();

        StringBuilder twenty = new StringBuilder();
        for (int i = 0; i < 20; i++) {
            twenty.append("장소 ").append(i).append('\n');
        }
        assertThat(preview(token, twenty.toString())).hasStatusOk();
    }

    @Test
    @DisplayName("토큰이 없거나 틀리면 401, 세션만 있어도 401, 다른 여행이나 보기 권한이면 403이다. 읽지 않는다")
    void requiresEditTokenOfTrip() {
        String text = siteUrl("/auth");
        assertThat(mvc.post().uri("/api/trips/{id}/candidates/preview", tripId)
                .contentType(MediaType.APPLICATION_JSON).content(json(text)).exchange())
                .hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(preview("not-a-token", text)).hasStatus(HttpStatus.UNAUTHORIZED);

        OAuth2User user = TestSupport.kakaoUser(TestSupport.newKakaoId(), "진수");
        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(new OAuth2AuthenticationToken(user, user.getAuthorities(), "kakao"));
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY, context);
        assertThat(mvc.post().uri("/api/trips/{id}/candidates/preview", tripId).session(session)
                .with(TestSupport.xsrf()).contentType(MediaType.APPLICATION_JSON).content(json(text)).exchange())
                .hasStatus(HttpStatus.UNAUTHORIZED);

        String otherTrip = trips.token(InviteRole.EDIT);
        assertForbidden(preview(otherTrip, text));
        String viewer = trips.join(tripId, InviteRole.VIEW).token();
        assertForbidden(preview(viewer, text));

        assertThat(mvc.post().uri("/api/trips/not-a-uuid/candidates/preview")
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content(json(text)).exchange())
                .hasStatus(HttpStatus.NOT_FOUND);
        assertThat(site.requests()).isEmpty();
    }

    // --- 도우미 ---

    private String siteUrl(String path) {
        return "http://" + HOTEL + ":" + site.port() + prefix + path;
    }

    private MvcTestResult preview(String bearer, String text) {
        return post(bearer, tripId).content(json(text)).exchange();
    }

    private MockMvcTester.MockMvcRequestBuilder post(String bearer, UUID trip) {
        return mvc.post().uri("/api/trips/{id}/candidates/preview", trip)
                .header("Authorization", "Bearer " + bearer)
                .contentType(MediaType.APPLICATION_JSON);
    }

    private static String json(String text) {
        StringBuilder escaped = new StringBuilder("{\"text\": \"");
        for (char c : text.toCharArray()) {
            switch (c) {
                case '"' -> escaped.append("\\\"");
                case '\\' -> escaped.append("\\\\");
                case '\n' -> escaped.append("\\n");
                case '\r' -> escaped.append("\\r");
                case '\t' -> escaped.append("\\t");
                default -> escaped.append(c);
            }
        }
        return escaped.append("\"}").toString();
    }

    private static String title(MvcTestResult result) {
        assertThat(result).hasStatusOk();
        return JsonPath.read(TestSupport.body(result), "$.candidates[0].title");
    }

    private static List<String> statuses(MvcTestResult result) {
        assertThat(result).hasStatusOk();
        return JsonPath.read(TestSupport.body(result), "$.candidates[*].status");
    }

    private static void assertValidation(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.BAD_REQUEST);
        assertThat(result).bodyJson().extractingPath("$.code").isEqualTo("VALIDATION");
    }

    private static void assertForbidden(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.FORBIDDEN);
        assertThat(result).bodyJson().extractingPath("$.code").isEqualTo("FORBIDDEN");
    }
}
