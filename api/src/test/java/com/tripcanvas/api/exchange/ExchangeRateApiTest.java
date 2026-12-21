package com.tripcanvas.api.exchange;

import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.FakeKakaoLocalServer;
import com.tripcanvas.api.TestSupport;
import com.tripcanvas.api.TestTrips;
import com.tripcanvas.api.invite.InviteRole;
import java.time.Duration;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/**
 * 가계부의 환율(결정 0094). Frankfurter는 가짜 서버가 흉내 낸다.
 *
 * <p>서버는 받은 환율을 통화마다 한 시간 둔다. 모든 테스트가 서버 하나를 나눠 쓰므로 테스트마다 다른 통화를 쓴다.
 */
@ApiIntegrationTest
@ExtendWith(OutputCaptureExtension.class)
class ExchangeRateApiTest {

    /** Frankfurter 응답에만 있는 글. 오류 응답과 로그에 새면 안 된다. */
    private static final String BODY_MARKER = "frankfurter-body-must-not-leak";

    @Autowired
    MockMvcTester mvc;

    @Autowired
    FakeKakaoLocalServer frankfurter;

    @Autowired
    TestTrips trips;

    @BeforeEach
    @AfterEach
    void resetFrankfurter() {
        frankfurter.reset();
    }

    @Test
    @DisplayName("통화 코드만 보내고 키 없이 우리 이름의 User-Agent를 싣는다. 받은 값을 한 시간 두어 다시 부르지 않는다")
    void fetchesAndKeeps() {
        frankfurter.reply(path("JPY"), 200, body("JPY", "8.3145", "2026-12-21"));

        MvcTestResult first = rate("JPY", trips.token(InviteRole.EDIT));
        MvcTestResult second = rate("JPY", trips.token(InviteRole.VIEW));

        for (MvcTestResult result : new MvcTestResult[] {first, second}) {
            assertThat(result).hasStatusOk().bodyJson().isStrictlyEqualTo("""
                    {"currency": "JPY", "rate": 8.3145, "date": "2026-12-21"}
                    """);
        }
        assertThat(frankfurter.requests()).singleElement().satisfies(request -> {
            assertThat(request.method()).isEqualTo("GET");
            assertThat(request.path()).isEqualTo("/v2/rate/JPY/KRW");
            assertThat(request.query()).isEmpty();
            assertThat(request.authorization()).isNull();
            assertThat(request.userAgent()).isEqualTo(ExchangeRateClient.USER_AGENT);
        });
    }

    @Test
    @DisplayName("소수 끝의 0을 지우고 지수 표기 없이 준다. 작은 환율도 그대로다")
    void plainNumbers() {
        frankfurter.reply(path("USD"), 200, body("USD", "1400.00", "2026-12-21"));
        frankfurter.reply(path("VND"), 200, body("VND", "0.051575", "2026-12-21"));

        assertThat(rate("USD", trips.token(InviteRole.EDIT))).hasStatusOk().bodyText()
                .contains("\"rate\":1400,").doesNotContain("E");
        assertThat(rate("VND", trips.token(InviteRole.EDIT))).hasStatusOk().bodyJson()
                .extractingPath("$.rate").isEqualTo(0.051575);
    }

    @Test
    @DisplayName("통화는 세 글자 대문자다. 원은 받지 않는다. Frankfurter를 부르지 않는다")
    void validation() {
        String token = trips.token(InviteRole.EDIT);
        for (String bad : new String[] {"jpy", "JP", "JPYY", "J1Y", "KRW"}) {
            assertThat(rate(bad, token)).as(bad).hasStatus(HttpStatus.BAD_REQUEST)
                    .hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                    .bodyJson().extractingPath("$.code").isEqualTo("VALIDATION");
        }
        assertThat(frankfurter.requests()).isEmpty();
    }

    @Test
    @DisplayName("참여자 토큰이 없거나 틀리면 401이다")
    void needsToken() {
        assertThat(mvc.get().uri("/api/exchange-rates/EUR").exchange()).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(rate("EUR", "not-a-token")).hasStatus(HttpStatus.UNAUTHORIZED)
                .bodyJson().extractingPath("$.code").isEqualTo("UNAUTHORIZED");
        assertThat(frankfurter.requests()).isEmpty();
    }

    @Test
    @DisplayName("Frankfurter가 모르는 통화(422, 404)면 404이고 두지 않는다")
    void unknownCurrency() {
        frankfurter.reply(path("ABC"), 422, "{\"status\": 422, \"message\": \"invalid currency: ABC\"}");
        frankfurter.reply(path("ABD"), 404, "{}");

        assertThat(rate("ABC", trips.token(InviteRole.EDIT))).hasStatus(HttpStatus.NOT_FOUND)
                .bodyJson().extractingPath("$.code").isEqualTo("NOT_FOUND");
        assertThat(rate("ABC", trips.token(InviteRole.EDIT))).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(rate("ABD", trips.token(InviteRole.EDIT))).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(frankfurter.requests()).hasSize(3);
    }

    @Test
    @DisplayName("Frankfurter가 500이면 502이고 본문을 로그와 응답에 담지 않는다. 실패는 두지 않고 다음에 다시 부른다")
    void serverError(CapturedOutput output) {
        frankfurter.reply(path("THB"), 500, "{\"message\": \"" + BODY_MARKER + "\"}");
        assertUnavailable(rate("THB", trips.token(InviteRole.EDIT)));

        frankfurter.reply(path("THB"), 200, body("THB", "40.12", "2026-12-21"));
        assertThat(rate("THB", trips.token(InviteRole.EDIT))).hasStatusOk();

        assertThat(frankfurter.requests()).hasSize(2);
        assertThat(output.getAll()).contains("환율 THB 실패: 상태 500").doesNotContain(BODY_MARKER);
    }

    @Test
    @DisplayName("약속과 다른 응답이면 502다. 다른 통화, 원이 아닌 기준, 범위 밖 환율, 날짜 없음, JSON이 아님")
    void malformed() {
        String token = trips.token(InviteRole.EDIT);
        String[] bodies = {
                body("USD", "8.3", "2026-12-21"),
                "{\"date\": \"2026-12-21\", \"base\": \"CNY\", \"quote\": \"USD\", \"rate\": 0.14}",
                body("CNY", "0", "2026-12-21"),
                body("CNY", "-195", "2026-12-21"),
                body("CNY", "100001", "2026-12-21"),
                body("CNY", "0.0000009", "2026-12-21"),
                "{\"date\": \"2026-12-21\", \"base\": \"CNY\", \"quote\": \"KRW\"}",
                "{\"base\": \"CNY\", \"quote\": \"KRW\", \"rate\": 195.1}",
                body("CNY", "195.1", "21/12/2026"),
                "<html>" + BODY_MARKER + "</html>",
        };
        for (String body : bodies) {
            frankfurter.reply(path("CNY"), 200, body);
            assertUnavailable(rate("CNY", token));
        }
    }

    @Test
    @DisplayName("Frankfurter가 3초 안에 답하지 않으면 502다")
    void timeout() {
        frankfurter.hang(path("TWD"));

        long started = System.nanoTime();
        MvcTestResult result = rate("TWD", trips.token(InviteRole.EDIT));
        Duration elapsed = Duration.ofNanos(System.nanoTime() - started);

        assertUnavailable(result);
        assertThat(elapsed).isBetween(Duration.ofMillis(2900), Duration.ofSeconds(8));
    }

    @Test
    @DisplayName("사람마다 60번까지 부르고 넘으면 429다. 둔 값을 줄 때도 센다")
    void rateLimitedPerPerson() {
        frankfurter.reply(path("EUR"), 200, body("EUR", "1500.5", "2026-12-21"));
        String token = trips.token(InviteRole.EDIT);

        for (int i = 0; i < 60; i++) {
            assertThat(rate("EUR", token)).as("%d번째", i + 1).hasStatusOk();
        }
        MvcTestResult blocked = null;
        // 부르는 동안 1분에 1번씩 풀린다. 금방 막혀야 한다.
        for (int i = 0; i < 5 && blocked == null; i++) {
            MvcTestResult result = rate("EUR", token);
            if (result.getResponse().getStatus() == 429) {
                blocked = result;
            }
        }

        assertThat(blocked).isNotNull();
        assertThat(blocked).hasStatus(HttpStatus.TOO_MANY_REQUESTS).hasHeader("Retry-After", "60")
                .bodyJson().extractingPath("$.code").isEqualTo("TOO_MANY_REQUESTS");
        assertThat(frankfurter.requests()).hasSize(1);
        assertThat(rate("EUR", trips.token(InviteRole.EDIT))).hasStatusOk();
    }

    // --- 도우미 ---

    private MvcTestResult rate(String currency, String token) {
        return mvc.get().uri("/api/exchange-rates/{currency}", currency)
                .header("Authorization", "Bearer " + token).exchange();
    }

    private static String path(String currency) {
        return "/v2/rate/" + currency + "/KRW";
    }

    private static String body(String base, String rate, String date) {
        return "{\"date\": \"" + date + "\", \"base\": \"" + base + "\", \"quote\": \"KRW\", \"rate\": " + rate + "}";
    }

    private static void assertUnavailable(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.BAD_GATEWAY)
                .hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .bodyJson().extractingPath("$.code").isEqualTo("EXCHANGE_RATE_UNAVAILABLE");
        assertThat(TestSupport.body(result)).doesNotContain(BODY_MARKER);
    }
}
