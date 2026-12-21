package com.tripcanvas.api.push;

import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.FakePushServer;
import com.tripcanvas.api.FakePushServer.Request;
import com.tripcanvas.api.TestTrips;
import com.tripcanvas.api.TestTrips.Member;
import com.tripcanvas.api.invite.InviteRole;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/**
 * 댓글 알림 부탁 {@code POST /api/trips/{id}/comment-notifications}(결정 0092).
 *
 * <p>푸시는 뒤에서 보내므로 가짜 푸시 서비스({@link FakePushServer})에 닿을 때까지 기다린다.
 * "보내지 않는다"는 받아야 하는 기기에 먼저 닿은 것을 본 뒤 잠깐 더 기다려 확인한다.
 */
@ApiIntegrationTest
@ExtendWith(OutputCaptureExtension.class)
class CommentNotificationApiTest {

    private static final String PLACE = "광안리 해변";

    @Autowired
    MockMvcTester mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    TestTrips trips;

    @Autowired
    FakePushServer push;

    Member minji;
    Member seoyeon;
    Member junho;

    /** 시험용 기기와 그 푸시 주소. */
    record Device(String endpoint, PushReceiver receiver) {
    }

    @BeforeEach
    void createTrip() {
        minji = trips.newMember(InviteRole.EDIT);
        seoyeon = trips.join(minji.tripId(), InviteRole.EDIT);
        junho = trips.join(minji.tripId(), InviteRole.VIEW);
        rename(minji, "민지");
        rename(seoyeon, "서연");
        rename(junho, "준호");
    }

    @Test
    @DisplayName("나를 불렀어요: 머리글, VAPID 서명, 푼 내용(제목의 조사, @이름, 모르는 사람)이 맞고 Topic이 없다")
    void mention() throws Exception {
        Device phone = device(seoyeon, true, true);
        String text = "<@%s>  밤에\n\n다시 와도 좋을 것 같아요 <@%s>".formatted(seoyeon.participantId(), UUID.randomUUID());
        long before = System.currentTimeMillis();

        MvcTestResult result = notify(minji, notice("pin-1", "comment-1", PLACE, text,
                List.of(seoyeon.participantId()), List.of(seoyeon.participantId())));

        assertThat(result).hasStatus(HttpStatus.ACCEPTED);
        assertThat(result.getResponse().getContentLength()).isZero();
        Request request = push.await(phone.endpoint(), 1).getFirst();
        long after = System.currentTimeMillis();
        assertThat(request.method()).isEqualTo("POST");
        assertThat(request.header("TTL")).isEqualTo("86400");
        assertThat(request.header("Content-Encoding")).isEqualTo("aes128gcm");
        assertThat(request.header("Content-Type")).isEqualTo("application/octet-stream");
        assertThat(request.header("Urgency")).isEqualTo("normal");
        assertThat(request.header("Topic")).isNull();
        assertVapid(request, before, after);

        Map<String, Object> payload = decrypt(phone, request);
        assertThat(payload).containsAllEntriesOf(Map.of(
                "v", 1,
                "kind", "mention",
                "tripId", minji.tripId().toString(),
                "pinId", "pin-1",
                "commentId", "comment-1",
                "trip", "테스트 여행",
                "sender", "민지",
                "place", PLACE,
                "title", "민지가 광안리 해변 댓글에서 나를 불렀어요",
                "body", "@서연 밤에 다시 와도 좋을 것 같아요 @알 수 없는 사람"));
        assertThat(((Number) payload.get("at")).longValue()).isBetween(before, after);
        assertThat(payload).hasSize(11);
    }

    @Test
    @DisplayName("새 댓글: 장소마다 같은 Topic을 붙이고, 받침 있는 이름에는 '이'를 쓴다. 장소 이름이 비면 '이름 없는 장소'다")
    void comment() throws Exception {
        Device phone = device(minji, true, true);

        assertThat(notify(seoyeon, notice("pin-7", "c-1", "   ", "  여기 어때요?  ", List.of(),
                List.of(minji.participantId())))).hasStatus(HttpStatus.ACCEPTED);
        assertThat(notify(seoyeon, notice("pin-7", "c-2", PLACE, "두 번째 댓글", List.of(),
                List.of(minji.participantId())))).hasStatus(HttpStatus.ACCEPTED);

        List<Request> requests = push.await(phone.endpoint(), 2);
        String topic = topic(minji.tripId() + ":pin-7");
        assertThat(requests).extracting(request -> request.header("Topic")).containsExactly(topic, topic);
        assertThat(topic).hasSize(32).matches("[A-Za-z0-9_-]+");
        List<Map<String, Object>> payloads = new ArrayList<>();
        for (Request request : requests) {
            payloads.add(decrypt(phone, request));
        }
        payloads.sort((a, b) -> a.get("commentId").toString().compareTo(b.get("commentId").toString()));
        assertThat(payloads.get(0)).containsAllEntriesOf(Map.of(
                "kind", "comment",
                "sender", "서연",
                "place", "이름 없는 장소",
                "title", "서연이 이름 없는 장소에 댓글을 남겼어요",
                "body", "여기 어때요?"));
        assertThat(payloads.get(1)).containsAllEntriesOf(Map.of(
                "title", "서연이 광안리 해변에 댓글을 남겼어요",
                "body", "두 번째 댓글"));
        assertThat(topic(minji.tripId() + ":pin-8")).isNotEqualTo(topic);
    }

    @Test
    @DisplayName("받는 사람: 켠 종류만 받고, 보낸 사람, 나간 사람, 다른 여행 사람은 받지 않는다. 불렀어요를 끈 사람은 따라가는 장소면 새 댓글로 받는다")
    void recipients() throws Exception {
        Member hana = trips.join(minji.tripId(), InviteRole.EDIT);
        Member elsewhere = trips.newMember(InviteRole.EDIT);
        Device seoyeonPhone = device(seoyeon, true, false);
        Device junhoPhone = device(junho, false, true);
        Device minjiPhone = device(minji, true, true);
        Device hanaPhone = device(hana, true, true);
        Device elsewherePhone = device(elsewhere, true, true);
        // 나간 사람. 구독을 남겨 두고 받는 사람 고르기만 본다.
        jdbc.update("update participant set removed_at = now() where id = ?", hana.participantId());
        List<UUID> nobody = List.of(junho.participantId(), hana.participantId(), elsewhere.participantId(),
                minji.participantId());
        List<UUID> nobodyFollowing = List.of(seoyeon.participantId(), hana.participantId(),
                elsewhere.participantId(), minji.participantId());

        // 준호는 불렀어요를, 서연은 새 댓글을 껐다. 하나는 나갔고, 다른 여행 사람과 보낸 민지는 뺀다.
        assertThat(notify(minji, notice("pin-1", "c-1", PLACE, "아무도 받지 않는다", nobody, nobodyFollowing)))
                .hasStatus(HttpStatus.ACCEPTED);
        assertThat(notify(minji, notice("pin-1", "c-2", PLACE, "둘이 받는다", List.of(seoyeon.participantId()),
                List.of(junho.participantId())))).hasStatus(HttpStatus.ACCEPTED);

        assertThat(kind(seoyeonPhone, push.await(seoyeonPhone.endpoint(), 1).getFirst())).isEqualTo("mention");
        assertThat(kind(junhoPhone, push.await(junhoPhone.endpoint(), 1).getFirst())).isEqualTo("comment");

        // 준호를 부르고 따라가는 사람으로도 넣으면 불렀어요는 꺼 두었으니 새 댓글로 받는다.
        assertThat(notify(minji, notice("pin-1", "c-3", PLACE, "<@%s> 여기".formatted(junho.participantId()),
                List.of(junho.participantId()), List.of(junho.participantId())))).hasStatus(HttpStatus.ACCEPTED);
        assertThat(kind(junhoPhone, push.await(junhoPhone.endpoint(), 2).get(1))).isEqualTo("comment");

        settle();
        assertThat(push.requests(seoyeonPhone.endpoint())).hasSize(1);
        assertThat(push.requests(junhoPhone.endpoint())).hasSize(2);
        assertThat(push.requests(minjiPhone.endpoint())).isEmpty();
        assertThat(push.requests(hanaPhone.endpoint())).isEmpty();
        assertThat(push.requests(elsewherePhone.endpoint())).isEmpty();
    }

    @Test
    @DisplayName("보기 권한이나 다른 여행의 토큰은 403, 입력이 틀리면 400이다. 참여자 id가 아닌 받는 사람만 버린다")
    void rejects() {
        Device phone = device(seoyeon, true, true);
        Member stranger = trips.newMember(InviteRole.EDIT);
        List<UUID> toSeoyeon = List.of(seoyeon.participantId());

        assertThat(notify(junho, notice("pin-1", "c-1", PLACE, "보기 권한", toSeoyeon, toSeoyeon)))
                .hasStatus(HttpStatus.FORBIDDEN).bodyJson().extractingPath("$.code").isEqualTo("FORBIDDEN");
        assertThat(mvc.post().uri("/api/trips/{id}/comment-notifications", minji.tripId())
                .header("Authorization", "Bearer " + stranger.token())
                .contentType(MediaType.APPLICATION_JSON)
                .content(notice("pin-1", "c-1", PLACE, "다른 여행", toSeoyeon, toSeoyeon)))
                .hasStatus(HttpStatus.FORBIDDEN);

        List<String> invalid = List.of(
                notice("pin-1", "c-1", PLACE, "열한 명", Collections.nCopies(11, seoyeon.participantId()), List.of()),
                notice("pin-1", "c-1", PLACE, "서른한 명", List.of(), Collections.nCopies(31, seoyeon.participantId())),
                notice("pin/1", "c-1", PLACE, "핀 id", toSeoyeon, List.of()),
                notice("", "c-1", PLACE, "핀 id", toSeoyeon, List.of()),
                notice("p".repeat(65), "c-1", PLACE, "핀 id", toSeoyeon, List.of()),
                notice("pin-1", "c 1", PLACE, "댓글 id", toSeoyeon, List.of()),
                notice("pin-1", "c-1", PLACE, "   ", toSeoyeon, List.of()),
                notice("pin-1", "c-1", PLACE, "가".repeat(1001), toSeoyeon, List.of()),
                notice("pin-1", "c-1", "가".repeat(101), "장소 이름", toSeoyeon, List.of()),
                """
                {"commentId": "c-1", "text": "글"}""",
                """
                {"pinId": "pin-1", "commentId": "c-1"}""");
        for (String body : invalid) {
            assertThat(notify(minji, body)).as(body)
                    .hasStatus(HttpStatus.BAD_REQUEST).bodyJson().extractingPath("$.code").isEqualTo("VALIDATION");
        }

        // 문서에 틀린 id가 섞여도 나머지에게는 보낸다.
        assertThat(notify(minji, """
                {"pinId": "pin-1", "commentId": "c-9", "text": "이것만 간다",
                 "mentions": ["not-a-uuid", null, "%s"], "followers": ["x"]}""".formatted(seoyeon.participantId())))
                .hasStatus(HttpStatus.ACCEPTED);
        push.await(phone.endpoint(), 1);
        settle();
        assertThat(push.requests(phone.endpoint())).hasSize(1);
    }

    @Test
    @DisplayName("푸시 서비스가 410이나 404로 답하면 그 주소의 구독을 모든 여행에서 지운다. 500이면 남기고 다시 보내지 않는다")
    void cleansUpGoneDevices() {
        Member seoyeonElsewhere = trips.newMember(InviteRole.EDIT);
        Device gone = device(seoyeon, true, true);
        Device missing = device(seoyeon, true, true);
        Device broken = device(seoyeon, true, true);
        subscribe(seoyeonElsewhere, gone);
        push.reply(gone.endpoint(), 410);
        push.reply(missing.endpoint(), 404);
        push.reply(broken.endpoint(), 500);
        assertThat(rows(gone)).isEqualTo(2);

        assertThat(notify(minji, notice("pin-1", "c-1", PLACE, "있어요?", List.of(seoyeon.participantId()),
                List.of()))).hasStatus(HttpStatus.ACCEPTED);

        push.await(gone.endpoint(), 1);
        push.await(missing.endpoint(), 1);
        push.await(broken.endpoint(), 1);
        eventually(() -> assertThat(rows(gone)).isZero());
        eventually(() -> assertThat(rows(missing)).isZero());
        settle();
        assertThat(rows(broken)).isOne();

        // 남은 기기에만 다시 간다.
        assertThat(notify(minji, notice("pin-1", "c-2", PLACE, "다시", List.of(seoyeon.participantId()),
                List.of()))).hasStatus(HttpStatus.ACCEPTED);
        push.await(broken.endpoint(), 2);
        settle();
        assertThat(push.requests(gone.endpoint())).hasSize(1);
        assertThat(push.requests(missing.endpoint())).hasSize(1);
    }

    @Test
    @DisplayName("로그에는 푸시 서비스의 호스트와 상태 코드만 남는다. 장소 이름, 글, 푸시 주소는 남지 않는다")
    void doesNotLogContent(CapturedOutput output) {
        Device broken = device(seoyeon, true, true);
        push.reply(broken.endpoint(), 500);
        String path = broken.endpoint().substring(broken.endpoint().lastIndexOf('/') + 1);

        assertThat(notify(minji, notice("pin-1", "c-1", "비밀장소-7f3a91", "비밀글-91c2", List.of(seoyeon.participantId()),
                List.of()))).hasStatus(HttpStatus.ACCEPTED);

        push.await(broken.endpoint(), 1);
        eventually(() -> assertThat(output.getAll()).contains("웹 푸시를 보내지 못했다 (127.0.0.1 상태 500)"));
        assertThat(output.getAll()).doesNotContain("비밀장소-7f3a91").doesNotContain("비밀글-91c2")
                .doesNotContain(path);
    }

    @Test
    @DisplayName("사람마다 호출 제한 push로 센다. 넘으면 429다")
    void rateLimited() {
        int accepted = 0;
        MvcTestResult last = null;
        for (int i = 0; i < 80; i++) {
            last = notify(minji, notice("pin-1", "c-" + i, PLACE, "제한", List.of(), List.of()));
            if (last.getResponse().getStatus() != HttpStatus.ACCEPTED.value()) {
                break;
            }
            accepted++;
        }
        assertThat(accepted).isGreaterThanOrEqualTo(60);
        assertThat(last).hasStatus(HttpStatus.TOO_MANY_REQUESTS)
                .bodyJson().extractingPath("$.code").isEqualTo("TOO_MANY_REQUESTS");
    }

    // --- 도우미 ---

    private void rename(Member member, String nickname) {
        jdbc.update("update participant set nickname = ? where id = ?", nickname, member.participantId());
    }

    private Device device(Member member, boolean mentions, boolean comments) {
        Device device = new Device(push.newEndpoint(), PushReceiver.create());
        assertThat(mvc.put().uri("/api/trips/{id}/push-subscription", member.tripId())
                .header("Authorization", "Bearer " + member.token())
                .contentType(MediaType.APPLICATION_JSON)
                .content(PushSubscriptionApiTest.body(device.endpoint(), device.receiver(), mentions, comments)))
                .hasStatus(HttpStatus.NO_CONTENT);
        return device;
    }

    /** 같은 기기를 다른 여행에서도 켠다. */
    private void subscribe(Member member, Device device) {
        assertThat(mvc.put().uri("/api/trips/{id}/push-subscription", member.tripId())
                .header("Authorization", "Bearer " + member.token())
                .contentType(MediaType.APPLICATION_JSON)
                .content(PushSubscriptionApiTest.body(device.endpoint(), device.receiver(), true, true)))
                .hasStatus(HttpStatus.NO_CONTENT);
    }

    private MvcTestResult notify(Member sender, String body) {
        return mvc.post().uri("/api/trips/{id}/comment-notifications", sender.tripId())
                .header("Authorization", "Bearer " + sender.token())
                .contentType(MediaType.APPLICATION_JSON).content(body).exchange();
    }

    private static String notice(String pinId, String commentId, String place, String text, List<UUID> mentions,
            List<UUID> followers) {
        return """
                {"pinId": "%s", "commentId": "%s", "place": "%s", "text": "%s", "mentions": %s, "followers": %s}"""
                .formatted(pinId, commentId, place, text.replace("\n", "\\n"), ids(mentions), ids(followers));
    }

    private static String ids(List<UUID> ids) {
        return ids.stream().map(id -> "\"" + id + "\"").collect(Collectors.joining(", ", "[", "]"));
    }

    private static Map<String, Object> decrypt(Device device, Request request) {
        return JsonPath.read(device.receiver().decryptText(request.body()), "$");
    }

    private static String kind(Device device, Request request) {
        return decrypt(device, request).get("kind").toString();
    }

    /** {@code Authorization: vapid t=…, k=…}. 서명이 공개 키로 맞고, aud가 푸시 서비스의 출처다. */
    private void assertVapid(Request request, long before, long after) throws Exception {
        String authorization = request.header("Authorization");
        assertThat(authorization).startsWith("vapid t=").endsWith(", k=" + ApiIntegrationTest.VAPID_PUBLIC_KEY);
        String jwt = authorization.substring("vapid t=".length(), authorization.indexOf(", k="));
        Map<String, Object> claims = VapidKeysTest.verify(jwt,
                P256.publicKey(P256.decodeBase64Url(ApiIntegrationTest.VAPID_PUBLIC_KEY)));
        assertThat(claims).containsEntry("aud", push.origin()).containsEntry("sub", ApiIntegrationTest.VAPID_SUBJECT);
        long twelveHours = 12 * 3600;
        assertThat(((Number) claims.get("exp")).longValue())
                .isBetween(before / 1000 + twelveHours - 1, after / 1000 + twelveHours + 1);
    }

    private int rows(Device device) {
        return jdbc.queryForObject("select count(*) from push_subscription where endpoint = ?", Integer.class,
                device.endpoint());
    }

    /** 서버와 따로 계산한 Topic. */
    private static String topic(String value) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        return Base64.getUrlEncoder().withoutPadding().encodeToString(digest).substring(0, 32);
    }

    /** 보내지 말아야 할 푸시가 늦게 닿을 틈을 준다. */
    private static void settle() {
        try {
            Thread.sleep(300);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    /** 뒤에서 하는 일이 끝날 때까지 5초까지 다시 확인한다. */
    private static void eventually(Runnable assertion) {
        long deadline = System.nanoTime() + 5_000_000_000L;
        while (true) {
            try {
                assertion.run();
                return;
            } catch (AssertionError e) {
                if (System.nanoTime() > deadline) {
                    throw e;
                }
                settleBriefly();
            }
        }
    }

    private static void settleBriefly() {
        try {
            Thread.sleep(20);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }
}
