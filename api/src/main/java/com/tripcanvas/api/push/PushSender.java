package com.tripcanvas.api.push;

import com.tripcanvas.api.push.PushSubscriptions.Subscription;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.DisposableBean;
import org.springframework.stereotype.Component;

/**
 * 푸시 서비스에 알림을 보낸다(RFC 8030·8291·8292, 결정 0092).
 *
 * <ul>
 *   <li>VAPID 키가 없으면 꺼져 있다({@link #enabled()}). 키가 틀리면 이 빈을 만들지 못해 서버가 뜨지 않는다.
 *   <li>요청을 기다리지 않는다. 가상 스레드에서 기기마다 따로 보낸다. 실패해도 다시 보내지 않는다.
 *   <li>푸시 서비스가 404나 410으로 답하면 그 주소의 구독을 모든 여행에서 지운다. 기기가 구독을 끊은 것이다.
 *   <li>로그에는 푸시 서비스의 호스트와 상태 코드만 남긴다. 푸시 주소 전체, 장소 이름, 글은 남기지 않는다.
 *   <li>리다이렉트를 따라가지 않는다. 정한 푸시 서비스 밖으로 요청이 나가지 않게 한다.
 * </ul>
 */
@Component
class PushSender implements DisposableBean {

    private static final Logger log = LoggerFactory.getLogger(PushSender.class);

    private final PushProperties properties;
    private final PushSubscriptions subscriptions;
    private final PushEndpoints endpoints;
    private final VapidKeys keys;
    private final HttpClient http;
    private final ExecutorService executor =
            Executors.newThreadPerTaskExecutor(Thread.ofVirtual().name("web-push-", 0).factory());

    /** 보낼 알림 하나. {@code topic}은 새 댓글만 있다. 같은 장소의 쌓인 알림을 푸시 서비스가 마지막 하나로 묶는다. */
    record Delivery(Subscription subscription, byte[] payload, String topic) {
    }

    PushSender(PushProperties properties, PushSubscriptions subscriptions) {
        this.properties = properties;
        this.subscriptions = subscriptions;
        this.endpoints = new PushEndpoints(properties.endpointHosts(), properties.requireHttps());
        this.keys = VapidKeys.parse(properties.publicKey(), properties.privateKey());
        String subject = properties.subject();
        if (keys == null) {
            log.info("웹 푸시가 꺼져 있다. VAPID_PUBLIC_KEY와 VAPID_PRIVATE_KEY가 모두 비었다. 댓글 알림을 보내지 않는다.");
        } else if (subject == null || subject.isBlank()) {
            log.info("VAPID_SUBJECT와 PUBLIC_ORIGIN이 비어 VAPID 서명에 sub를 넣지 않는다. 애플 기기는 알림을 받지 못한다.");
        } else if (!hasContactSubject(subject)) {
            log.warn("VAPID_SUBJECT가 mailto: 나 https:// 로 시작하지 않는다. 푸시 서비스가 받지 않을 수 있다.");
        }
        this.http = HttpClient.newBuilder()
                .connectTimeout(properties.timeout())
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
    }

    boolean enabled() {
        return keys != null;
    }

    /** VAPID 공개 키. 꺼져 있으면 {@code null}이다. */
    String publicKey() {
        return keys == null ? null : keys.publicKey();
    }

    PushEndpoints endpoints() {
        return endpoints;
    }

    /** 뒤에서 보낸다. 바로 돌아온다. 꺼져 있으면 아무것도 하지 않는다. */
    void sendLater(List<Delivery> deliveries) {
        if (keys == null) {
            return;
        }
        for (Delivery delivery : deliveries) {
            try {
                executor.execute(() -> send(delivery));
            } catch (RejectedExecutionException e) {
                log.warn("서버가 내려가는 중이라 웹 푸시를 보내지 못했다.");
                return;
            }
        }
    }

    private void send(Delivery delivery) {
        Subscription subscription = delivery.subscription();
        URI endpoint;
        try {
            endpoint = new URI(subscription.endpoint());
        } catch (Exception e) {
            log.warn("저장된 푸시 주소를 읽지 못해 건너뛰었다.");
            return;
        }
        String host = PushEndpoints.hostOf(endpoint);
        if (!endpoints.isAllowed(endpoint)) {
            log.warn("정한 푸시 서비스가 아니라 건너뛰었다 ({})", host);
            return;
        }
        try {
            byte[] body = WebPushEncryption.encrypt(delivery.payload(),
                    P256.publicKey(P256.decodeBase64Url(subscription.p256dh())),
                    P256.decodeBase64Url(subscription.auth()));
            HttpRequest.Builder request = HttpRequest.newBuilder(endpoint)
                    .timeout(properties.timeout())
                    .header("TTL", Long.toString(properties.ttl().toSeconds()))
                    .header("Content-Encoding", "aes128gcm")
                    .header("Content-Type", "application/octet-stream")
                    .header("Urgency", "normal")
                    .header("Authorization", keys.authorization(endpoint, properties.subject(), Instant.now()))
                    .POST(HttpRequest.BodyPublishers.ofByteArray(body));
            if (delivery.topic() != null) {
                request.header("Topic", delivery.topic());
            }
            int status = http.send(request.build(), HttpResponse.BodyHandlers.discarding()).statusCode();
            if (status >= 200 && status < 300) {
                return;
            }
            if (status == 404 || status == 410) {
                int deleted = subscriptions.deleteEndpoint(subscription.endpoint());
                log.info("푸시 서비스가 구독이 없다고 답해 그 기기의 구독 {}줄을 지웠다 ({} 상태 {})", deleted, host, status);
                return;
            }
            log.warn("웹 푸시를 보내지 못했다 ({} 상태 {})", host, status);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            log.warn("웹 푸시를 보내다 멈췄다 ({})", host);
        } catch (Exception e) {
            // 예외 메시지에는 주소가 들 수 있어 종류만 남긴다.
            log.warn("웹 푸시를 보내지 못했다 ({} {})", host, e.getClass().getSimpleName());
        }
    }

    private static boolean hasContactSubject(String subject) {
        String lower = subject.strip().toLowerCase(Locale.ROOT);
        return lower.startsWith("mailto:") || lower.startsWith("https://");
    }

    /** 보내는 중인 알림은 시간 초과만큼 기다려 준다. */
    @Override
    public void destroy() throws InterruptedException {
        executor.shutdown();
        if (!executor.awaitTermination(properties.timeout().toMillis() + 1_000, TimeUnit.MILLISECONDS)) {
            executor.shutdownNow();
        }
    }
}
