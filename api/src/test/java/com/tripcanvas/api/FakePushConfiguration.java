package com.tripcanvas.api;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;

/**
 * 웹 푸시의 푸시 서비스를 흉내 내는 {@link FakePushServer}를 띄운다(결정 0092).
 *
 * <p>푸시 주소는 기기가 구독할 때 주므로 바꿀 설정이 없다. 테스트가 {@link FakePushServer#newEndpoint()}를 구독 요청에 넣는다.
 * 서버는 {@code 127.0.0.1}의 http라서 {@link ApiIntegrationTest}가 정한 푸시 주소 규칙을 풀어 둔다.
 */
@TestConfiguration(proxyBeanMethods = false)
public class FakePushConfiguration {

    @Bean(destroyMethod = "close")
    FakePushServer fakePushServer() {
        return FakePushServer.start();
    }
}
