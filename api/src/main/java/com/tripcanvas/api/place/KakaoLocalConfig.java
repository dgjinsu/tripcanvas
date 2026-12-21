package com.tripcanvas.api.place;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/** {@link KakaoLocalProperties}, {@link RouteProperties}, {@link PhotonProperties}, {@link NominatimProperties}를 읽는다. */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties({KakaoLocalProperties.class, RouteProperties.class, PhotonProperties.class,
        NominatimProperties.class})
class KakaoLocalConfig {
}
