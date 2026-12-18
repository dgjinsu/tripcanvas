package com.tripcanvas.api.extract;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/** {@link PlaceExtractProperties}를 읽는다. */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(PlaceExtractProperties.class)
class PlaceExtractConfig {
}
