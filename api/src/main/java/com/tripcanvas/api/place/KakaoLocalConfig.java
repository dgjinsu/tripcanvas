package com.tripcanvas.api.place;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/** {@link KakaoLocalProperties}와 {@link RouteProperties}를 읽는다. */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties({KakaoLocalProperties.class, RouteProperties.class})
class KakaoLocalConfig {
}
