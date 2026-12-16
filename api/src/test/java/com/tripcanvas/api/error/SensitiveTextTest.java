package com.tripcanvas.api.error;

import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.TestSupport;
import com.tripcanvas.api.TestTrips;
import com.tripcanvas.api.TestTrips.Member;
import com.tripcanvas.api.invite.InviteRole;
import com.tripcanvas.api.participant.ParticipantColor;
import java.net.URI;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** 사람이 보낸 글, 토큰, 초대 코드가 오류 응답과 로그에 남지 않는다(결정 0051). */
@ApiIntegrationTest
@ExtendWith(OutputCaptureExtension.class)
class SensitiveTextTest {

    private static final String SECRET = "biseojeong-7f3a91";

    @Autowired
    MockMvcTester mvc;

    @Autowired
    TestTrips trips;

    @Test
    @DisplayName("읽지 못한 본문, 틀린 토큰, 없는 초대 코드는 응답과 로그에 되돌아오지 않는다")
    void doesNotEchoInput(CapturedOutput output) {
        Member member = trips.newMember(InviteRole.EDIT);
        // 로그를 실제로 잡고 있는지부터 본다.
        LoggerFactory.getLogger(getClass()).warn("로그를 잡는다");
        assertThat(output.getAll()).contains("로그를 잡는다");

        MvcTestResult brokenJson = mvc.post().uri("/api/trips/{id}/candidates/preview", member.tripId())
                .header("Authorization", "Bearer " + member.token())
                .contentType(MediaType.APPLICATION_JSON).content("{\"text\": " + SECRET + "}").exchange();
        MvcTestResult wrongType = mvc.put().uri("/api/trips/{id}", member.tripId())
                .header("Authorization", "Bearer " + member.token())
                .contentType(MediaType.APPLICATION_JSON).content("{\"startDate\": \"" + SECRET + "\"}").exchange();
        MvcTestResult badToken = mvc.get().uri("/api/trips/{id}", member.tripId())
                .header("Authorization", "Bearer " + SECRET).exchange();
        MvcTestResult badCode = mvc.get().uri("/api/invites/{code}", SECRET).exchange();
        MvcTestResult badParameter = mvc.get().uri("/api/places/address?lat={lat}&lng=129", SECRET)
                .header("Authorization", "Bearer " + member.token()).exchange();

        assertThat(brokenJson).hasStatus(400);
        assertThat(wrongType).hasStatus(400);
        assertThat(badToken).hasStatus(401);
        assertThat(badCode).hasStatus(404);
        assertThat(badParameter).hasStatus(400);
        for (MvcTestResult result : new MvcTestResult[] {brokenJson, wrongType, badToken, badCode, badParameter}) {
            // instance에는 부른 주소가 그대로 들어간다. 보낸 사람이 이미 아는 값이라 뺀다.
            assertThat(TestSupport.body(result).replaceAll("\"instance\":\"[^\"]*\"", "")).doesNotContain(SECRET);
            assertThat(result.getResponse().getHeaderNames())
                    .allSatisfy(name -> assertThat(result.getResponse().getHeaders(name).toString())
                            .doesNotContain(SECRET));
        }
        assertThat(output.getAll()).doesNotContain(SECRET).doesNotContain(member.token());
    }

    @Test
    @DisplayName("DB가 담지 못하는 글자(U+0000)는 500이 아니라 400 VALIDATION이다")
    void nulCharacter() {
        Member member = trips.newMember(InviteRole.EDIT);
        long owner = TestSupport.newKakaoId();

        assertValidation(putTrip(member, "부산\\u0000여행", "부산"));
        assertValidation(putTrip(member, "부산 여행", "부\\u0000산"));

        MvcTestResult created = mvc.post().uri("/api/trips")
                .with(TestSupport.kakaoLogin(owner, "진수")).with(TestSupport.xsrf())
                .contentType(MediaType.APPLICATION_JSON).content(trip("부산 여행", "부산")).exchange();
        MvcTestResult invites = mvc.get().uri("/api/trips/{id}/invites", TestSupport.read(created, "$.trip.id"))
                .with(TestSupport.kakaoLogin(owner, "진수")).exchange();
        assertValidation(mvc.post().uri("/api/invites/{code}/join", TestSupport.read(invites, "$.edit"))
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"nickname\": \"지\\u0000민\", \"color\": \"%s\"}"
                        .formatted(ParticipantColor.ALL.get(3)))
                .exchange());
        assertThat(mvc.get().uri(URI.create("/api/invites/a%00b")).exchange()).hasStatus4xxClientError();
    }

    private MvcTestResult putTrip(Member member, String title, String region) {
        return mvc.put().uri("/api/trips/{id}", member.tripId())
                .header("Authorization", "Bearer " + member.token())
                .contentType(MediaType.APPLICATION_JSON).content(trip(title, region)).exchange();
    }

    private static String trip(String title, String region) {
        return """
                {"title": "%s", "startDate": "2027-01-10", "endDate": "2027-01-12", "region": "%s"}"""
                .formatted(title, region);
    }

    private static void assertValidation(MvcTestResult result) {
        assertThat(result).hasStatus(400);
        assertThat(TestSupport.read(result, "$.code")).isEqualTo("VALIDATION");
    }
}
