package com.tripcanvas.api.auth;

import java.net.InetAddress;
import java.net.URI;
import java.util.List;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.security.oauth2.client.registration.ClientRegistration;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.stereotype.Component;

/**
 * 카카오 로그인 주소가 진짜 카카오인지 뜰 때 한 번 본다(결정 0052). 아니면 서버가 뜨지 않는다.
 *
 * <p>브라우저 E2E는 이 주소를 같은 컴퓨터의 가짜 카카오로 바꾼다. 가짜로 로그인하면 누구든 될 수 있으므로,
 * 서버가 이 컴퓨터 안에서만 요청을 받을 때({@code server.address}가 loopback)만 받아 준다.
 * 운영 서버는 컨테이너 바깥의 Nginx에서 요청을 받아야 해서 이 조건에 들지 못한다.
 */
@Component
class KakaoLoginAddressCheck {

    /** 글자 그대로만 본다. 이름을 DNS로 풀면 답이 나중에 바뀔 수 있다. */
    private static final Set<String> LOOPBACK_HOSTS = Set.of("127.0.0.1", "localhost", "[::1]");

    KakaoLoginAddressCheck(ClientRegistrationRepository registrations,
            @Value("${server.address:#{null}}") InetAddress serverAddress) {
        check(registrations.findByRegistrationId("kakao"), serverAddress);
    }

    /** @param serverAddress 서버가 요청을 받는 주소. 정하지 않았으면 모든 주소이고 {@code null}이다 */
    static void check(ClientRegistration kakao, InetAddress serverAddress) {
        boolean onlyThisComputer = serverAddress != null && serverAddress.isLoopbackAddress();
        ClientRegistration.ProviderDetails provider = kakao.getProviderDetails();
        for (String address : List.of(provider.getAuthorizationUri(), provider.getTokenUri(),
                provider.getUserInfoEndpoint().getUri())) {
            URI uri = URI.create(address);
            if (!isKakao(uri) && !(onlyThisComputer && isLoopback(uri))) {
                throw new IllegalStateException("카카오 로그인 주소가 카카오가 아니다: " + address
                        + ". 가짜 주소는 server.address가 127.0.0.1일 때만 쓴다.");
            }
        }
    }

    private static boolean isKakao(URI uri) {
        return "https".equals(uri.getScheme()) && uri.getHost() != null && uri.getHost().endsWith(".kakao.com");
    }

    private static boolean isLoopback(URI uri) {
        return uri.getHost() != null && LOOPBACK_HOSTS.contains(uri.getHost());
    }
}
