package com.tripcanvas.api.place;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/** {@link OsmPlaceDetailsProperties}를 읽는다(결정 0105). */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(OsmPlaceDetailsProperties.class)
class OsmPlaceDetailsConfig {
}
