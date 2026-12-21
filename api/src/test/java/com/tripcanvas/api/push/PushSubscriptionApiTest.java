package com.tripcanvas.api.push;

import static com.tripcanvas.api.TestSupport.kakaoLogin;
import static com.tripcanvas.api.TestSupport.newKakaoId;
import static com.tripcanvas.api.TestSupport.read;
import static com.tripcanvas.api.TestSupport.readUuid;
import static com.tripcanvas.api.TestSupport.verifiedClaims;
import static com.tripcanvas.api.TestSupport.xsrf;
import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.FakePushServer;
import com.tripcanvas.api.TestTrips;
import com.tripcanvas.api.TestTrips.Member;
import com.tripcanvas.api.auth.KakaoAccount;
import com.tripcanvas.api.invite.InviteRole;
import com.tripcanvas.api.trip.TripService;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** 이 기기 알림 켜고 끄기와 구독을 지우는 때(결정 0092). */
@ApiIntegrationTest
class PushSubscriptionApiTest {

    @Autowired
    MockMvcTester mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    TestTrips trips;

    @Autowired
    FakePushServer push;

    @Autowired
    TripService tripService;

    // --- 공개 키 ---

    @Test
    @DisplayName("GET /api/push/key: 로그인 없이 VAPID 공개 키를 준다")
    void publicKey() {
        assertThat(mvc.get().uri("/api/push/key")).hasStatusOk().bodyJson().isStrictlyEqualTo("""
                {"publicKey": "%s"}
                """.formatted(ApiIntegrationTest.VAPID_PUBLIC_KEY));
    }

    // --- 켜기 ---

    @Test
    @DisplayName("PUT /api/trips/{id}/push-subscription: 편집과 보기 권한 모두 켠다. 204이고 받은 값을 그대로 적는다")
    void subscribe() {
        Member editor = trips.newMember(InviteRole.EDIT);
        Member viewer = trips.join(editor.tripId(), InviteRole.VIEW);
        PushReceiver phone = PushReceiver.create();
        String editorEndpoint = push.newEndpoint();
        String viewerEndpoint = push.newEndpoint();

        assertThat(subscribe(editor, editorEndpoint, phone, true, false)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(subscribe(viewer, viewerEndpoint, PushReceiver.create(), false, true))
                .hasStatus(HttpStatus.NO_CONTENT);

        assertThat(jdbc.queryForMap("select participant_id, p256dh, auth, mentions, comments"
                + " from push_subscription where trip_id = ? and endpoint = ?", editor.tripId(), editorEndpoint))
                .isEqualTo(Map.of("participant_id", editor.participantId(), "p256dh", phone.p256dh(),
                        "auth", phone.auth(), "mentions", true, "comments", false));
        assertThat(rowsOf(viewer.participantId())).containsExactly(viewerEndpoint);
    }

    @Test
    @DisplayName("다른 여행의 토큰이면 403, 경로의 id가 UUID가 아니면 404, 토큰이 없으면 401이다. 적지 않는다")
    void wrongCaller() {
        Member member = trips.newMember(InviteRole.EDIT);
        UUID otherTrip = trips.newTrip();
        String endpoint = push.newEndpoint();

        assertThat(mvc.put().uri("/api/trips/{id}/push-subscription", otherTrip)
                .header("Authorization", "Bearer " + member.token())
                .contentType(MediaType.APPLICATION_JSON).content(body(endpoint, PushReceiver.create(), true, true)))
                .hasStatus(HttpStatus.FORBIDDEN).bodyJson().extractingPath("$.code").isEqualTo("FORBIDDEN");
        assertThat(mvc.put().uri("/api/trips/{id}/push-subscription", "not-a-trip")
                .header("Authorization", "Bearer " + member.token())
                .contentType(MediaType.APPLICATION_JSON).content(body(endpoint, PushReceiver.create(), true, true)))
                .hasStatus(HttpStatus.NOT_FOUND);
        assertThat(mvc.put().uri("/api/trips/{id}/push-subscription", member.tripId())
                .contentType(MediaType.APPLICATION_JSON).content(body(endpoint, PushReceiver.create(), true, true)))
                .hasStatus(HttpStatus.UNAUTHORIZED);

        assertThat(count("select count(*) from push_subscription where endpoint = ?", endpoint)).isZero();
    }

    @Test
    @DisplayName("정한 푸시 서비스가 아니거나, 사용자 정보가 있거나, 기기 키가 틀리면 400 VALIDATION이다. 적지 않는다")
    void rejectsBadInput() {
        Member member = trips.newMember(InviteRole.EDIT);
        PushReceiver device = PushReceiver.create();
        String endpoint = push.newEndpoint();
        byte[] point = P256.decodeBase64Url(device.p256dh());
        point[64] ^= 1;
        String offCurve = P256.encodeBase64Url(point);

        List<String> bodies = new ArrayList<>(List.of(
                body("https://evil.example.com/push/1", device, true, true),
                body("http://10.0.0.1/push/1", device, true, true),
                body(endpoint.replace("http://", "http://someone@"), device, true, true),
                body("/push/relative", device, true, true),
                body(endpoint + "/" + "a".repeat(1000), device, true, true),
                body(endpoint + "/가", device, true, true),
                keysBody(endpoint, offCurve, device.auth()),
                keysBody(endpoint, device.p256dh().substring(0, 40), device.auth()),
                keysBody(endpoint, device.p256dh(), device.auth() + "AAAA"),
                keysBody(endpoint, device.p256dh(), "not base64!"),
                keysBody(endpoint, device.p256dh(), null),
                """
                {"endpoint": "%s", "mentions": true, "comments": true}""".formatted(endpoint),
                """
                {"endpoint": "%s", "keys": {"p256dh": "%s", "auth": "%s"}, "comments": true}"""
                        .formatted(endpoint, device.p256dh(), device.auth()),
                """
                {"keys": {"p256dh": "%s", "auth": "%s"}, "mentions": true, "comments": true}"""
                        .formatted(device.p256dh(), device.auth())));
        for (String body : bodies) {
            assertThat(put(member, body)).as(body)
                    .hasStatus(HttpStatus.BAD_REQUEST).bodyJson().extractingPath("$.code").isEqualTo("VALIDATION");
        }

        assertThat(rowsOf(member.participantId())).isEmpty();
    }

    // --- 끄기 ---

    @Test
    @DisplayName("둘 다 끄면 이 기기의 줄을 지운다. 키가 없어도 되고, 줄이 없어도 204다. 다른 기기는 그대로다")
    void turnOff() {
        Member member = trips.newMember(InviteRole.VIEW);
        String phone = push.newEndpoint();
        String laptop = push.newEndpoint();
        assertThat(subscribe(member, phone, PushReceiver.create(), true, true)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(subscribe(member, laptop, PushReceiver.create(), true, true)).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(put(member, """
                {"endpoint": "%s", "mentions": false, "comments": false}""".formatted(phone)))
                .hasStatus(HttpStatus.NO_CONTENT);
        assertThat(rowsOf(member.participantId())).containsExactly(laptop);

        assertThat(put(member, """
                {"endpoint": "%s", "keys": null, "mentions": false, "comments": false}""".formatted(phone)))
                .hasStatus(HttpStatus.NO_CONTENT);
        assertThat(rowsOf(member.participantId())).containsExactly(laptop);

        // DB가 담지 못하는 글자는 500이 아니라 400이다.
        assertThat(put(member, """
                {"endpoint": "%s\\u0000", "mentions": false, "comments": false}""".formatted(laptop)))
                .hasStatus(HttpStatus.BAD_REQUEST).bodyJson().extractingPath("$.code").isEqualTo("VALIDATION");
        assertThat(put(member, """
                {"mentions": false, "comments": false}"""))
                .hasStatus(HttpStatus.BAD_REQUEST).bodyJson().extractingPath("$.code").isEqualTo("VALIDATION");
        assertThat(rowsOf(member.participantId())).containsExactly(laptop);
    }

    @Test
    @DisplayName("같은 기기를 같은 여행의 다른 참여자가 켜면 줄이 그 사람 것으로 바뀐다. 다른 여행의 줄은 따로다")
    void sameDeviceOtherParticipant() {
        Member minji = trips.newMember(InviteRole.EDIT);
        Member junho = trips.join(minji.tripId(), InviteRole.VIEW);
        Member elsewhere = trips.newMember(InviteRole.EDIT);
        String endpoint = push.newEndpoint();
        PushReceiver device = PushReceiver.create();

        assertThat(subscribe(minji, endpoint, device, true, true)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(subscribe(elsewhere, endpoint, device, true, true)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(subscribe(junho, endpoint, device, false, true)).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(jdbc.queryForList("select participant_id from push_subscription where endpoint = ?"
                        + " order by trip_id = ? desc", UUID.class, endpoint, minji.tripId()))
                .containsExactly(junho.participantId(), elsewhere.participantId());
        assertThat(jdbc.queryForObject("select mentions from push_subscription where trip_id = ? and endpoint = ?",
                Boolean.class, minji.tripId(), endpoint)).isFalse();
    }

    @Test
    @DisplayName("한 참여자는 기기 10대까지다. 넘으면 가장 오래 다시 적지 않은 기기를 지운다")
    void deviceCap() {
        Member member = trips.newMember(InviteRole.EDIT);
        List<String> endpoints = new ArrayList<>();
        for (int i = 0; i < 10; i++) {
            endpoints.add(push.newEndpoint());
            assertThat(subscribe(member, endpoints.get(i), PushReceiver.create(), true, true))
                    .hasStatus(HttpStatus.NO_CONTENT);
        }
        assertThat(rowsOf(member.participantId())).hasSize(10);

        // 첫 기기를 다시 적으면 가장 최근이 된다. 그다음 새 기기가 오면 두 번째 기기가 빠진다.
        assertThat(subscribe(member, endpoints.getFirst(), PushReceiver.create(), true, true))
                .hasStatus(HttpStatus.NO_CONTENT);
        String eleventh = push.newEndpoint();
        assertThat(subscribe(member, eleventh, PushReceiver.create(), true, true)).hasStatus(HttpStatus.NO_CONTENT);

        List<String> expected = new ArrayList<>(endpoints);
        expected.remove(1);
        expected.add(eleventh);
        assertThat(rowsOf(member.participantId())).containsExactlyInAnyOrderElementsOf(expected);
    }

    // --- 지우는 때 ---

    @Test
    @DisplayName("참여자를 내보내거나 스스로 나가면 그 사람의 구독을 지운다. 남은 사람의 구독은 그대로다")
    void removeAndLeave() {
        Trip trip = createTrip();
        Member minji = trip.join("민지", "#DB2777");
        Member junho = trip.join("준호", "#047857");
        subscribe(trip.owner(), push.newEndpoint(), PushReceiver.create(), true, true);
        subscribe(minji, push.newEndpoint(), PushReceiver.create(), true, true);
        subscribe(minji, push.newEndpoint(), PushReceiver.create(), true, true);
        subscribe(junho, push.newEndpoint(), PushReceiver.create(), true, true);

        assertThat(mvc.delete().uri("/api/trips/{id}/participants/{pid}", trip.id(), minji.participantId())
                .with(kakaoLogin(trip.kakaoId(), "진수")).with(xsrf())).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(rowsOf(minji.participantId())).isEmpty();
        assertThat(rowsOf(junho.participantId())).hasSize(1);

        assertThat(mvc.post().uri("/api/trips/{id}/leave", trip.id())
                .header("Authorization", "Bearer " + junho.token())).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(rowsOf(junho.participantId())).isEmpty();
        assertThat(rowsOf(trip.ownerId())).hasSize(1);
    }

    @Test
    @DisplayName("여행을 지우거나 탈퇴하면 DB가 그 여행의 구독을 지운다")
    void deleteTripAndAccount() {
        Trip deleted = createTrip();
        Member minji = deleted.join("민지", "#DB2777");
        subscribe(minji, push.newEndpoint(), PushReceiver.create(), true, true);
        subscribe(deleted.owner(), push.newEndpoint(), PushReceiver.create(), true, true);
        assertThat(count("select count(*) from push_subscription where trip_id = ?", deleted.id())).isEqualTo(2);

        assertThat(mvc.delete().uri("/api/trips/{id}", deleted.id()).with(kakaoLogin(deleted.kakaoId(), "진수"))
                .with(xsrf())).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(count("select count(*) from push_subscription where trip_id = ?", deleted.id())).isZero();

        Trip owned = createTrip();
        subscribe(owned.join("서연", "#DB2777"), push.newEndpoint(), PushReceiver.create(), true, true);
        assertThat(count("select count(*) from push_subscription where trip_id = ?", owned.id())).isOne();

        // 탈퇴(결정 0089)가 여행을 지우는 길이다. 카카오 연결 끊기는 이 시험과 상관없다.
        tripService.deleteAllOwned(new KakaoAccount(owned.kakaoId(), "진수"));
        assertThat(count("select count(*) from push_subscription where trip_id = ?", owned.id())).isZero();
    }

    // --- 도우미 ---

    /** 만든 사람의 세션으로 만든 여행. */
    record Trip(long kakaoId, UUID id, UUID ownerId, String ownerToken, String editCode, MockMvcTester mvc) {

        /** 편집 초대 링크로 들어온 참여자. */
        Member join(String nickname, String color) {
            MvcTestResult joined = mvc.post().uri("/api/invites/{code}/join", editCode)
                    .contentType(MediaType.APPLICATION_JSON)
                    .content("{\"nickname\": \"%s\", \"color\": \"%s\"}".formatted(nickname, color)).exchange();
            assertThat(joined).hasStatusOk();
            return new Member(id, readUuid(joined, "$.participantId"), read(joined, "$.participantToken"));
        }

        Member owner() {
            return new Member(id, ownerId, ownerToken);
        }
    }

    private Trip createTrip() {
        long kakaoId = newKakaoId();
        MvcTestResult created = mvc.post().uri("/api/trips").with(kakaoLogin(kakaoId, "진수")).with(xsrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"title": "부산 2박 3일", "startDate": "2027-03-14", "endDate": "2027-03-16", "region": "부산"}
                        """)
                .exchange();
        assertThat(created).hasStatus(HttpStatus.CREATED);
        String ownerToken = read(created, "$.participantToken");
        UUID tripId = readUuid(created, "$.trip.id");
        String editCode = read(mvc.get().uri("/api/trips/{id}/invites", tripId).with(kakaoLogin(kakaoId, "진수"))
                .exchange(), "$.edit");
        return new Trip(kakaoId, tripId, UUID.fromString(verifiedClaims(ownerToken).getSubject()), ownerToken,
                editCode, mvc);
    }

    private MvcTestResult subscribe(Member member, String endpoint, PushReceiver device, boolean mentions,
            boolean comments) {
        return put(member, body(endpoint, device, mentions, comments));
    }

    private MvcTestResult put(Member member, String body) {
        return mvc.put().uri("/api/trips/{id}/push-subscription", member.tripId())
                .header("Authorization", "Bearer " + member.token())
                .contentType(MediaType.APPLICATION_JSON).content(body).exchange();
    }

    static String body(String endpoint, PushReceiver device, boolean mentions, boolean comments) {
        return """
                {"endpoint": "%s", "keys": {"p256dh": "%s", "auth": "%s"}, "mentions": %s, "comments": %s}"""
                .formatted(endpoint, device.p256dh(), device.auth(), mentions, comments);
    }

    private static String keysBody(String endpoint, String p256dh, String auth) {
        return """
                {"endpoint": "%s", "keys": {"p256dh": %s, "auth": %s}, "mentions": true, "comments": true}"""
                .formatted(endpoint, json(p256dh), json(auth));
    }

    private static String json(String value) {
        return value == null ? "null" : "\"" + value + "\"";
    }

    private List<String> rowsOf(UUID participantId) {
        return jdbc.queryForList("select endpoint from push_subscription where participant_id = ?", String.class,
                participantId);
    }

    private int count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Integer.class, args);
    }
}
