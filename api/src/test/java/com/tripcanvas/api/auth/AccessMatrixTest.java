package com.tripcanvas.api.auth;

import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.TestSupport;
import com.tripcanvas.api.TestTrips;
import com.tripcanvas.api.TestTrips.Member;
import com.tripcanvas.api.invite.InviteRole;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.UUID;
import java.util.function.UnaryOperator;
import org.assertj.core.api.SoftAssertions;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MockMvcTester.MockMvcRequestBuilder;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

/**
 * 모든 API를 들어오면 안 되는 사람으로 불러 본다(결정 0051).
 *
 * <p>API 목록은 컨트롤러에서 읽는다. 새 API를 더하면 여기에 저절로 들어오고, 권한 확인을 빠뜨리면 실패한다.
 * 어느 쪽 인증을 쓰는지는 {@link SecurityConfig#PARTICIPANT_REQUESTS}와 {@link SecurityConfig#LEAVE_REQUEST}가 정한다.
 */
@ApiIntegrationTest
class AccessMatrixTest {

    private static final String TRIP_BODY = """
            {"title": "바꾼 여행", "startDate": "2027-01-10", "endDate": "2027-01-12", "region": "부산"}""";

    /** 이 기기 알림 켜기(결정 0092). 기기 키는 RFC 8291 부록 A의 받는 쪽 키다. */
    private static final String PUSH_SUBSCRIPTION_BODY = """
            {"endpoint": "http://127.0.0.1:9/push/access-matrix",
             "keys": {"p256dh": "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
                      "auth": "BTBZMqHH6r4Tts7J_aSIgg"},
             "mentions": true, "comments": true}""";

    @Autowired
    MockMvcTester mvc;

    @Autowired
    TestTrips trips;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    @Qualifier("requestMappingHandlerMapping")
    RequestMappingHandlerMapping mappings;

    /** API 하나. {@code path}는 {@code /api/trips/{id}} 같은 모양이다. */
    private record Api(HttpMethod method, String path) {

        boolean isOpen() {
            return path.startsWith("/api/invites/") || path.startsWith("/api/recaps/") || path.equals("/api/push/key");
        }

        boolean isParticipantApi() {
            MockHttpServletRequest request = new MockHttpServletRequest(method.name(),
                    path.replaceAll("\\{[^}]+}", "x"));
            return SecurityConfig.PARTICIPANT_REQUESTS.matches(request) || isLeave();
        }

        /** 여행에서 나가기(결정 0085). 토큰으로 부르지만 나간 사람과 보기 권한도 부른다 */
        boolean isLeave() {
            MockHttpServletRequest request = new MockHttpServletRequest(method.name(),
                    path.replaceAll("\\{[^}]+}", "x"));
            return SecurityConfig.LEAVE_REQUEST.matches(request);
        }

        /** 보기 권한도 부르는 쓰기. 나가기와 이 기기 알림 켜고 끄기(결정 0092)다 */
        boolean viewerMayWrite() {
            return isLeave() || path.equals("/api/trips/{id}/push-subscription");
        }

        boolean isTripApi() {
            return path.startsWith("/api/trips/{id}");
        }

        boolean isWrite() {
            return method != HttpMethod.GET;
        }

        @Override
        public String toString() {
            return method + " " + path;
        }
    }

    private List<Api> apis;

    @BeforeEach
    void readApis() {
        apis = new ArrayList<>();
        mappings.getHandlerMethods().forEach((info, handler) -> {
            if (!handler.getBeanType().getName().startsWith("com.tripcanvas.")) {
                return;
            }
            // 메서드를 적지 않은 매핑은 모든 메서드를 받아 PARTICIPANT_REQUESTS를 비켜 갈 수 있다.
            assertThat(info.getMethodsCondition().getMethods()).as("%s의 메서드", handler).isNotEmpty();
            info.getMethodsCondition().getMethods().forEach(method -> info.getPatternValues()
                    .forEach(path -> apis.add(new Api(method.asHttpMethod(), path))));
        });
        apis.sort(Comparator.comparing(Api::toString));
    }

    @Test
    @DisplayName("목록에 세 종류의 API가 모두 있다. 목록을 못 읽어 통과하는 일을 막는다")
    void listsEveryKind() {
        assertThat(apis).hasSizeGreaterThanOrEqualTo(20);
        assertThat(apis).filteredOn(Api::isOpen).hasSize(5);
        assertThat(apis).filteredOn(Api::isParticipantApi).hasSizeGreaterThanOrEqualTo(9)
                .noneMatch(Api::isOpen);
        assertThat(apis).allMatch(api -> api.path().startsWith("/api/"));
    }

    @Test
    @DisplayName("로그인하지 않으면 초대 API, 여행 기록 보기, 웹 푸시 공개 키 말고는 모두 401이다")
    void anonymous() {
        UUID trip = trips.newTrip();

        // CSRF에 먼저 걸려 403이 나오지 않게 쿠키와 헤더는 맞춰 보낸다.
        check(apis.stream().filter(api -> !api.isOpen()).toList(), trip, 401,
                request -> request.with(TestSupport.xsrf()));
    }

    @Test
    @DisplayName("토큰으로 부르는 API는 세션이 있어도 401이고, 세션으로 부르는 API는 토큰이 있어도 401이다")
    void wrongKindOfLogin() {
        Member member = trips.newMember(InviteRole.EDIT);

        check(apis.stream().filter(Api::isParticipantApi).toList(), member.tripId(), 401,
                request -> request.session(kakaoSession()).with(TestSupport.xsrf()));
        check(apis.stream().filter(api -> !api.isParticipantApi() && !api.isOpen()).toList(), member.tripId(), 401,
                request -> request.header("Authorization", "Bearer " + member.token()).with(TestSupport.xsrf()));
    }

    @Test
    @DisplayName("내보낸 사람과 지운 여행의 토큰은 어느 API든 401이다. 나가기만 내보낸 사람에게 204다")
    void removedMemberAndDeletedTrip() {
        List<Api> participantApis = apis.stream().filter(Api::isParticipantApi).toList();

        Member removed = trips.newMember(InviteRole.EDIT);
        jdbc.update("update participant set removed_at = now() where id = ?", removed.participantId());
        check(participantApis.stream().filter(api -> !api.isLeave()).toList(), removed.tripId(), 401,
                bearer(removed));
        // 나가기는 나간 사람이 다시 불러도 같은 답을 준다(결정 0085). 내보낸 사람도 같은 상태다.
        check(participantApis.stream().filter(Api::isLeave).toList(), removed.tripId(), 204, bearer(removed));

        Member deleted = trips.newMember(InviteRole.EDIT);
        jdbc.update("delete from trip where id = ?", deleted.tripId());
        check(participantApis, deleted.tripId(), 401, bearer(deleted));
    }

    @Test
    @DisplayName("다른 여행의 토큰은 여행 API에서 모두 403이다")
    void tokenOfOtherTrip() {
        UUID trip = trips.newTrip();
        Member other = trips.newMember(InviteRole.EDIT);

        check(apis.stream().filter(Api::isParticipantApi).filter(Api::isTripApi).toList(), trip, 403,
                bearer(other));
    }

    @Test
    @DisplayName("보기 토큰으로는 쓰는 여행 API가 모두 403이다. 여행에서 나가기와 이 기기 알림 켜고 끄기는 뺀다")
    void viewerCannotWrite() {
        Member viewer = trips.newMember(InviteRole.VIEW);

        check(apis.stream().filter(Api::isParticipantApi).filter(Api::isTripApi).filter(Api::isWrite)
                        .filter(api -> !api.viewerMayWrite()).toList(),
                viewer.tripId(), 403, bearer(viewer));
        assertThat(jdbc.queryForObject("select title from trip where id = ?", String.class, viewer.tripId()))
                .isEqualTo("테스트 여행");
    }

    @Test
    @DisplayName("만든 사람이 아닌 카카오 계정은 세션으로 부르는 여행 API가 모두 403이고, 지운 여행은 만든 사람도 404다")
    void sessionOfOtherPersonAndDeletedTrip() {
        List<Api> ownerApis = apis.stream()
                .filter(api -> !api.isParticipantApi()).filter(Api::isTripApi).toList();
        long owner = TestSupport.newKakaoId();
        UUID trip = TestSupport.readUuid(mvc.post().uri("/api/trips")
                .with(TestSupport.kakaoLogin(owner, "진수")).with(TestSupport.xsrf())
                .contentType(MediaType.APPLICATION_JSON).content(TRIP_BODY).exchange(), "$.trip.id");

        check(ownerApis, trip, 403, request -> request
                .with(TestSupport.kakaoLogin(TestSupport.newKakaoId(), "남")).with(TestSupport.xsrf()));

        jdbc.update("delete from trip where id = ?", trip);
        check(ownerApis, trip, 404, request -> request
                .with(TestSupport.kakaoLogin(owner, "진수")).with(TestSupport.xsrf()));
    }

    @Test
    @DisplayName("약관에 동의하지 않은 카카오 계정은 세션 API가 모두 403 CONSENT_REQUIRED다. 내 정보, 동의, 내 여행 목록, 탈퇴만 뺀다")
    void sessionBeforeConsent() {
        long owner = TestSupport.newKakaoId();
        UUID trip = TestSupport.readUuid(mvc.post().uri("/api/trips")
                .with(TestSupport.kakaoLogin(owner, "진수")).with(TestSupport.xsrf())
                .contentType(MediaType.APPLICATION_JSON).content(TRIP_BODY).exchange(), "$.trip.id");
        // 예전 판에 동의한 사람이다. 처음 로그인한 사람도 같다(account/ConsentApiTest).
        jdbc.update("update terms_consent set privacy_version = '2000-01-01' where kakao_account_id = ?", owner);
        List<String> allowed = List.of("GET /api/me", "POST /api/me/consent", "DELETE /api/me", "GET /api/trips");
        List<Api> blocked = apis.stream().filter(api -> !api.isParticipantApi() && !api.isOpen())
                .filter(api -> !allowed.contains(api.toString())).toList();

        assertThat(blocked).isNotEmpty();
        SoftAssertions softly = new SoftAssertions();
        for (Api api : blocked) {
            MvcTestResult result = request(api, trip)
                    .with(TestSupport.newcomerLogin(owner, "진수")).with(TestSupport.xsrf()).exchange();
            softly.assertThat(result.getResponse().getStatus()).as(api.toString()).isEqualTo(403);
            softly.assertThat(TestSupport.body(result)).as(api.toString()).contains("CONSENT_REQUIRED");
        }
        softly.assertAll();
        assertThat(jdbc.queryForObject("select count(*) from trip where id = ?", Long.class, trip)).isOne();
    }

    @Test
    @DisplayName("세션으로 쓰는 API는 CSRF 값이 없으면 만든 사람이라도 403이다")
    void writeWithoutCsrf() {
        UUID trip = trips.newTrip();

        check(apis.stream().filter(api -> !api.isParticipantApi() && !api.isOpen()).filter(Api::isWrite).toList(),
                trip, 403, request -> request.with(TestSupport.kakaoLogin(TestSupport.newKakaoId(), "진수")));
    }

    /**
     * 로그인한 사람의 실제 세션. {@link TestSupport#kakaoLogin}은 세션을 읽지 않는 체인에도 로그인을 넣어 버려서
     * 쿠키만 보낸 요청이 막히는지 볼 수 없다.
     */
    private static MockHttpSession kakaoSession() {
        OAuth2User user = TestSupport.kakaoUser(TestSupport.newKakaoId(), "진수");
        SecurityContext context = SecurityContextHolder.createEmptyContext();
        context.setAuthentication(new OAuth2AuthenticationToken(user, user.getAuthorities(), "kakao"));
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(HttpSessionSecurityContextRepository.SPRING_SECURITY_CONTEXT_KEY, context);
        return session;
    }

    private static UnaryOperator<MockMvcRequestBuilder> bearer(Member member) {
        return request -> request.header("Authorization", "Bearer " + member.token());
    }

    /** API를 모두 부르고 상태 코드가 다른 것을 한꺼번에 보여 준다. */
    private void check(List<Api> targets, UUID trip, int expected, UnaryOperator<MockMvcRequestBuilder> as) {
        assertThat(targets).isNotEmpty();
        SoftAssertions softly = new SoftAssertions();
        for (Api api : targets) {
            MvcTestResult result = as.apply(request(api, trip)).exchange();
            softly.assertThat(result.getResponse().getStatus()).as(api.toString()).isEqualTo(expected);
        }
        softly.assertAll();
    }

    /** 입력은 맞게 채운다. 권한보다 입력에 먼저 걸리면 권한을 보지 못한다. */
    private MockMvcRequestBuilder request(Api api, UUID trip) {
        String path = api.path()
                .replace("{id}", trip.toString())
                .replace("{role}", "EDIT")
                .replaceAll("\\{[^}]+}", UUID.randomUUID().toString());
        MockMvcRequestBuilder request = mvc.method(api.method()).uri(path);
        if (!api.isWrite()) {
            return request;
        }
        if (api.path().endsWith("/photos")) {
            return request.contentType(MediaType.IMAGE_JPEG)
                    .content(new byte[] {(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0});
        }
        String body = switch (api.path()) {
            case "/api/trips", "/api/trips/{id}" -> TRIP_BODY;
            case "/api/trips/{id}/candidates/preview" -> "{\"text\": \"국제시장\"}";
            case "/api/trips/{id}/recap" -> "{\"days\": [{\"number\": 1, \"stops\": [{\"name\": \"해운대\"}]}]}";
            case "/api/trips/{id}/push-subscription" -> PUSH_SUBSCRIPTION_BODY;
            case "/api/trips/{id}/comment-notifications" -> """
                    {"pinId": "pin-1", "commentId": "comment-1", "place": "광안리 해변", "text": "여기 어때요?",
                     "mentions": [], "followers": []}""";
            default -> "{\"role\": \"EDIT\"}";
        };
        return request.contentType(MediaType.APPLICATION_JSON).content(body);
    }
}
