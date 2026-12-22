package com.tripcanvas.api.place;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;

/** {@link WorldStationProperties}를 읽는다(결정 0106). */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(WorldStationProperties.class)
class WorldStationConfig {
}
