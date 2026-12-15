package com.tripcanvas.api.preview;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * 링크 미리보기의 HTTP 클라이언트와 주소 확인을 만든다.
 *
 * <p>테스트는 {@link HostResolver}와 {@link AddressGuard}를 {@code @Primary} 빈으로 바꿔 가짜 사이트에 붙는다.
 */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(LinkPreviewProperties.class)
@EnableScheduling
class LinkPreviewConfig {

    @Bean
    HostResolver systemHostResolver() {
        return HostResolver.system();
    }

    @Bean
    AddressGuard internalAddressGuard() {
        return AddressGuard.internalAddresses();
    }

    @Bean(destroyMethod = "close")
    LinkFetcher linkFetcher(HostResolver resolver, AddressGuard guard, LinkPreviewProperties properties) {
        return new LinkFetcher(resolver, guard, properties.timeout());
    }
}
