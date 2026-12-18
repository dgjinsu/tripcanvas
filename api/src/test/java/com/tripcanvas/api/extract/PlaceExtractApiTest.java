package com.tripcanvas.api.extract;

import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.FakeClaudeServer;
import com.tripcanvas.api.TestTrips;
import com.tripcanvas.api.TestTrips.Member;
import com.tripcanvas.api.invite.InviteRole;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/**
 * {@code /api/trips/{id}/candidates/extract}(결정 0081). Anthropic은 {@link FakeClaudeServer}가 흉내 낸다.
 * 실제 Anthropic API를 부르지 않는다.
 */
@ApiIntegrationTest
class PlaceExtractApiTest {

    private static final JsonMapper JSON = JsonMapper.builder().build();

    @Autowired
    MockMvcTester mvc;

    @Autowired
    TestTrips trips;

    @Autowired
    FakeClaudeServer claude;

    private Member member;

    @BeforeEach
    void setUp() {
        claude.reset();
        member = trips.newMember(InviteRole.EDIT);
    }

    @AfterEach
    void tearDown() {
        claude.reset();
    }

    @Test
    @DisplayName("키가 있으면 켜져 있고 보낼 수 있는 글자 수를 알려 준다. 보기 권한도 물을 수 있다")
    void status() {
        Member viewer = trips.join(member.tripId(), InviteRole.VIEW);

        MvcTestResult result = mvc.get().uri("/api/trips/{id}/candidates/extract", member.tripId())
                .header("Authorization", "Bearer " + viewer.token()).exchange();

        assertThat(result).hasStatusOk();
        assertThat(result).bodyJson().isStrictlyEqualTo("{\"enabled\": true, \"maxLength\": 5000}");
        assertThat(claude.requests()).isEmpty();
    }

    @Test
    @DisplayName("글을 Anthropic에 보내 장소 이름을 받는다. 키는 서버에서만 보내고, 구조화된 출력과 낮은 effort로 부른다")
    void extractsNames() {
        claude.replyPlaces("해운대 암소갈비집", "흰여울문화마을");
        String text = "민지: 첫날 저녁은 해운대 암소갈비집 어때?\n준호: 좋아! 다음 날은 흰여울문화마을 가자";

        MvcTestResult result = extract(member, text);

        assertThat(result).hasStatusOk();
        assertThat(result).bodyJson().isStrictlyEqualTo("{\"names\": [\"해운대 암소갈비집\", \"흰여울문화마을\"]}");
        assertThat(claude.requests()).singleElement().satisfies(request -> {
            assertThat(request.method()).isEqualTo("POST");
            assertThat(request.path()).isEqualTo("/v1/messages");
            // SDK는 키를 Authorization 머리글로 보낸다. 이 컴퓨터의 다른 자격 증명이 아니라 설정한 키여야 한다.
            assertThat(request.authorization()).isEqualTo("Bearer " + ApiIntegrationTest.CLAUDE_API_KEY);
            JsonNode body = JSON.readTree(request.body());
            assertThat(body.get("model").asString()).isEqualTo("claude-haiku-5-5");
            assertThat(body.get("output_config").get("effort").asString()).isEqualTo("low");
            assertThat(body.get("output_config").get("format").get("type").asString()).isEqualTo("json_schema");
            assertThat(body.get("system").asString()).contains("<pasted>");
            assertThat(body.get("messages").get(0).get("content").asString())
                    .isEqualTo("<pasted>\n" + text + "\n</pasted>");
        });
    }

    @Test
    @DisplayName("AI의 답은 믿지 않는다. 글에 없는 이름, 너무 긴 이름, 같은 이름, 문자열이 아닌 것은 버린다")
    void distrustsAnswer() {
        claude.replyText("end_turn", """
                {"places": ["감천문화마을", "https://evil.example", "감천  문화마을", 42, null,
                            "%s", "Cafe ONION", "국제시장"]}
                """.formatted("가".repeat(51)));
        String text = "감천문화마을 꼭! 그리고 cafe onion 성수, 국제시장, " + "가".repeat(60);

        MvcTestResult result = extract(member, text);

        assertThat(result).hasStatusOk();
        assertThat(result).bodyJson().isStrictlyEqualTo(
                "{\"names\": [\"감천문화마을\", \"Cafe ONION\", \"국제시장\"]}");
    }

    @Test
    @DisplayName("Anthropic이 실패하거나, 거절하거나, 답이 잘리거나, JSON이 아니면 502 AI_UNAVAILABLE이다")
    void unavailable() {
        claude.replyStatus(500, "{\"type\":\"error\",\"error\":{\"type\":\"api_error\",\"message\":\"x\"}}");
        assertCode(extract(member, "국제시장"), HttpStatus.BAD_GATEWAY, "AI_UNAVAILABLE");

        claude.replyText("refusal", "");
        assertCode(extract(trips.newMember(InviteRole.EDIT), "국제시장"), HttpStatus.BAD_GATEWAY, "AI_UNAVAILABLE");

        claude.replyText("max_tokens", "{\"places\": [\"국제");
        assertCode(extract(trips.newMember(InviteRole.EDIT), "국제시장"), HttpStatus.BAD_GATEWAY, "AI_UNAVAILABLE");

        claude.replyText("end_turn", "국제시장");
        assertCode(extract(trips.newMember(InviteRole.EDIT), "국제시장"), HttpStatus.BAD_GATEWAY, "AI_UNAVAILABLE");
    }

    @Test
    @DisplayName("빈 글과 5,000자를 넘는 글은 Anthropic을 부르기 전에 400이다")
    void validatesText() {
        assertCode(extract(member, "  \n "), HttpStatus.BAD_REQUEST, "VALIDATION");
        assertCode(extract(member, "가".repeat(5_001)), HttpStatus.BAD_REQUEST, "VALIDATION");

        assertThat(extract(trips.newMember(InviteRole.EDIT), "가".repeat(5_000))).hasStatusOk();
        assertThat(claude.requests()).hasSize(1);
    }

    @Test
    @DisplayName("보기 권한이나 다른 여행의 토큰은 403, 토큰이 없으면 401이다")
    void permissions() {
        Member viewer = trips.join(member.tripId(), InviteRole.VIEW);
        assertCode(extract(viewer, "국제시장"), HttpStatus.FORBIDDEN, "FORBIDDEN");

        Member other = trips.newMember(InviteRole.EDIT);
        assertCode(post(other.token(), member.tripId(), "국제시장"), HttpStatus.FORBIDDEN, "FORBIDDEN");

        assertThat(mvc.post().uri("/api/trips/{id}/candidates/extract", member.tripId())
                .contentType(MediaType.APPLICATION_JSON).content(body("국제시장")).exchange())
                .hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(claude.requests()).isEmpty();
    }

    @Test
    @DisplayName("한 사람이 정한 횟수를 넘게 부르면 429이고 Anthropic을 부르지 않는다")
    void limitsPerPerson() {
        for (int i = 0; i < ApiIntegrationTest.EXTRACTS_PER_PERSON; i++) {
            assertThat(extract(member, "국제시장")).hasStatusOk();
        }

        MvcTestResult blocked = extract(member, "국제시장");

        assertCode(blocked, HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_REQUESTS");
        assertThat(blocked.getResponse().getHeader("Retry-After")).isNotBlank();
        assertThat(claude.requests()).hasSize(ApiIntegrationTest.EXTRACTS_PER_PERSON);
        // 다른 사람은 따로 센다.
        assertThat(extract(trips.newMember(InviteRole.EDIT), "국제시장")).hasStatusOk();
    }

    @Test
    @DisplayName("부른 횟수와 쓴 토큰을 지표로 낸다. 글은 지표에 남지 않는다")
    void metrics() {
        claude.replyPlaces("국제시장");
        assertThat(extract(member, "비밀 메모 국제시장")).hasStatusOk();

        assertThat(mvc.get().uri("/actuator/prometheus")).hasStatusOk().bodyText()
                .contains("tripcanvas_ai_place_extract_calls_total{outcome=\"ok\"}")
                .contains("tripcanvas_ai_place_extract_tokens_total{type=\"input\"}")
                .doesNotContain("비밀 메모");
    }

    private void assertCode(MvcTestResult result, HttpStatus status, String code) {
        assertThat(result).hasStatus(status);
        assertThat(result).bodyJson().extractingPath("$.code").isEqualTo(code);
    }

    private MvcTestResult extract(Member who, String text) {
        return post(who.token(), who.tripId(), text);
    }

    private MvcTestResult post(String token, java.util.UUID tripId, String text) {
        return mvc.post().uri("/api/trips/{id}/candidates/extract", tripId)
                .header("Authorization", "Bearer " + token)
                .contentType(MediaType.APPLICATION_JSON).content(body(text)).exchange();
    }

    private static String body(String text) {
        return JSON.writeValueAsString(Map.of("text", text));
    }
}
