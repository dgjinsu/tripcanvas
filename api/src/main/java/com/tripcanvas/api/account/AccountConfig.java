package com.tripcanvas.api.account;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/** {@link KakaoUnlinkProperties}를 읽는다. */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(KakaoUnlinkProperties.class)
class AccountConfig {
}
