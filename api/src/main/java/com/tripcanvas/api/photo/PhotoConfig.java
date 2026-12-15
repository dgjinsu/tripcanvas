package com.tripcanvas.api.photo;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** 사진 저장소를 만든다. {@code S3_*} 값이 비어 있으면 사진 API만 502이고 서버는 뜬다. */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(PhotoProperties.class)
class PhotoConfig {

    private static final Logger log = LoggerFactory.getLogger(PhotoConfig.class);

    @Bean
    PhotoStorage photoStorage(PhotoProperties properties) {
        if (!properties.storageConfigured()) {
            log.warn("파일 저장소(S3_*)가 비어 있다. 사진을 올리거나 볼 수 없다.");
            return PhotoStorage.unconfigured();
        }
        return new S3PhotoStorage(properties);
    }
}
