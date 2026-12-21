package com.tripcanvas.api.push;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.FakePushServer;
import com.tripcanvas.api.TestTrips;
import com.tripcanvas.api.TestTrips.Member;
import com.tripcanvas.api.auth.ParticipantToken;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.invite.InviteRole;
import com.tripcanvas.api.push.PushDtos.CommentNotificationRequest;
import com.tripcanvas.api.push.PushDtos.SubscriptionKeys;
import com.tripcanvas.api.push.PushDtos.SubscriptionRequest;
import java.time.Duration;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import tools.jackson.databind.json.JsonMapper;

/**
 * VAPID 키가 없어 웹 푸시가 꺼진 서버(결정 0092). 공유 컨텍스트는 키가 있으므로 키 없는 {@link PushService}를 따로 만든다.
 * 키가 틀린 설정으로 서버가 뜨지 않는 것도 본다.
 */
@ApiIntegrationTest
class PushDisabledTest {

    @Autowired
    PushSubscriptions subscriptions;

    @Autowired
    PushService enabledService;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    JsonMapper json;

    @Autowired
    TestTrips trips;

    @Autowired
    FakePushServer push;

    PushSender sender;
    PushService service;

    @BeforeEach
    void disabled() {
        PushProperties off = properties("", "");
        sender = new PushSender(off, subscriptions);
        service = new PushService(subscriptions, sender, jdbc, json, off);
    }

    @AfterEach
    void close() throws InterruptedException {
        sender.destroy();
    }

    @Test
    @DisplayName("공개 키는 null이고, 켜기는 503 PUSH_UNAVAILABLE이다. 입력이 틀리면 그래도 400이다")
    void cannotTurnOn() {
        Member member = trips.newMember(InviteRole.EDIT);
        PushReceiver device = PushReceiver.create();
        String endpoint = push.newEndpoint();

        assertThat(service.publicKey()).isNull();
        assertThatThrownBy(() -> service.subscribe(token(member), member.tripId(), request(endpoint, device, true)))
                .isInstanceOfSatisfying(ApiException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.PUSH_UNAVAILABLE));
        assertThat(ErrorCode.PUSH_UNAVAILABLE.status()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
        assertThatThrownBy(() -> service.subscribe(token(member), member.tripId(),
                new SubscriptionRequest("https://evil.example.com/x",
                        new SubscriptionKeys(device.p256dh(), device.auth()), true, true)))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.VALIDATION));
        assertThat(rows(endpoint)).isZero();
    }

    @Test
    @DisplayName("꺼져 있어도 이 기기 알림 끄기는 줄을 지운다")
    void canTurnOff() {
        Member member = trips.newMember(InviteRole.EDIT);
        String endpoint = push.newEndpoint();
        enabledService.subscribe(token(member), member.tripId(), request(endpoint, PushReceiver.create(), true));
        assertThat(rows(endpoint)).isOne();

        service.subscribe(token(member), member.tripId(), new SubscriptionRequest(endpoint, null, false, false));

        assertThat(rows(endpoint)).isZero();
    }

    @Test
    @DisplayName("댓글 알림 부탁은 입력만 보고 아무것도 보내지 않는다")
    void notifyDoesNothing() throws InterruptedException {
        Member minji = trips.newMember(InviteRole.EDIT);
        Member seoyeon = trips.join(minji.tripId(), InviteRole.EDIT);
        String endpoint = push.newEndpoint();
        enabledService.subscribe(token(seoyeon), seoyeon.tripId(), request(endpoint, PushReceiver.create(), true));
        List<String> mention = List.of(seoyeon.participantId().toString());

        service.notifyComment(token(minji), minji.tripId(),
                new CommentNotificationRequest("pin-1", "c-1", "광안리 해변", "여기 어때요?", mention, mention));
        assertThatThrownBy(() -> service.notifyComment(token(minji), minji.tripId(),
                new CommentNotificationRequest("pin-1", "c-1", "광안리 해변", " ", mention, mention)))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.code()).isEqualTo(ErrorCode.VALIDATION));

        Thread.sleep(300);
        assertThat(push.requests(endpoint)).isEmpty();
    }

    @Test
    @DisplayName("키가 하나만 있거나, 틀리거나, 짝이 아니면 PushSender를 만들지 못해 서버가 뜨지 않는다")
    void badKeysStopStartup() {
        String publicKey = ApiIntegrationTest.VAPID_PUBLIC_KEY;
        String privateKey = ApiIntegrationTest.VAPID_PRIVATE_KEY;
        for (PushProperties bad : List.of(properties(publicKey, ""), properties("", privateKey),
                properties(publicKey, "short"), properties(WebPushEncryptionTest.UA_PUBLIC, privateKey))) {
            assertThatThrownBy(() -> new PushSender(bad, subscriptions)).isInstanceOf(IllegalArgumentException.class)
                    .hasMessageNotContaining(privateKey);
        }
    }

    private static PushProperties properties(String publicKey, String privateKey) {
        return new PushProperties(publicKey, privateKey, "", List.of("127.0.0.1"), false, Duration.ofSeconds(2),
                Duration.ofDays(1), 10);
    }

    /** 서비스를 바로 부르므로 토큰 대신 확인을 마친 토큰의 내용을 만든다. 모두 편집 권한이다. */
    private static ParticipantToken token(Member member) {
        return new ParticipantToken(member.participantId(), member.tripId(), InviteRole.EDIT);
    }

    private static SubscriptionRequest request(String endpoint, PushReceiver device, boolean on) {
        return new SubscriptionRequest(endpoint, new SubscriptionKeys(device.p256dh(), device.auth()), on, on);
    }

    private int rows(String endpoint) {
        return jdbc.sql("select count(*) from push_subscription where endpoint = ?").param(endpoint)
                .query(Integer.class).single();
    }
}
