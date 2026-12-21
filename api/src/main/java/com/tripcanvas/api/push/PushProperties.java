package com.tripcanvas.api.push;

import java.time.Duration;
import java.util.List;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 웹 푸시 설정({@code tripcanvas.push}, 결정 0092).
 *
 * @param publicKey VAPID 공개 키({@code VAPID_PUBLIC_KEY}). 비밀 키와 함께 비우면 푸시를 끈다
 * @param privateKey VAPID 비밀 키({@code VAPID_PRIVATE_KEY}). 응답과 로그에 담지 않는다
 * @param subject VAPID 서명의 {@code sub}. 푸시 서비스가 문제를 알릴 연락처({@code mailto:}나 {@code https://})다. 비면 넣지 않는다
 * @param endpointHosts 받는 푸시 주소의 호스트. {@code *.example.com}은 그 아래 모든 호스트다
 * @param requireHttps 푸시 주소가 https여야 하는지. 테스트만 끈다
 * @param timeout 푸시 서비스에 연결하고 답을 받는 시간
 * @param ttl 푸시 서비스가 기기를 기다려 주는 시간({@code TTL} 머리글)
 * @param maxDevicesPerParticipant 한 참여자가 켤 수 있는 기기 수. 넘으면 가장 오래 고치지 않은 줄을 지운다
 */
@ConfigurationProperties("tripcanvas.push")
record PushProperties(String publicKey, String privateKey, String subject, List<String> endpointHosts,
        boolean requireHttps, Duration timeout, Duration ttl, int maxDevicesPerParticipant) {

    PushProperties {
        endpointHosts = endpointHosts == null ? List.of() : List.copyOf(endpointHosts);
        if (timeout == null || ttl == null || maxDevicesPerParticipant < 1) {
            throw new IllegalArgumentException(
                    "tripcanvas.push: timeout, ttl, max-devices-per-participant(1 이상)를 정한다.");
        }
    }

    /** 비밀 키가 로그에 찍히지 않게 숨긴다. */
    @Override
    public String toString() {
        return "PushProperties[publicKey=" + publicKey + ", subject=" + subject + ", endpointHosts=" + endpointHosts
                + ", requireHttps=" + requireHttps + ", timeout=" + timeout + ", ttl=" + ttl
                + ", maxDevicesPerParticipant=" + maxDevicesPerParticipant + ", privateKey=***]";
    }
}
