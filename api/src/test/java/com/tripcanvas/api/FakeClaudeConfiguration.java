package com.tripcanvas.api;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.test.context.DynamicPropertyRegistrar;

/** Anthropic API를 {@link FakeClaudeServer}로 바꾼다. {@code tripcanvas.place-extract.base-url}을 그 서버 주소로 바꾼다. */
@TestConfiguration(proxyBeanMethods = false)
public class FakeClaudeConfiguration {

    @Bean(destroyMethod = "close")
    FakeClaudeServer fakeClaudeServer() {
        return FakeClaudeServer.start();
    }

    @Bean
    DynamicPropertyRegistrar fakeClaudeBaseUrl(FakeClaudeServer server) {
        return registry -> registry.add("tripcanvas.place-extract.base-url", server::baseUrl);
    }
}
