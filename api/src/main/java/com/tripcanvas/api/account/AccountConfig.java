package com.tripcanvas.api.account;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/** {@link KakaoUnlinkProperties}를 읽고, 약관 동의 확인을 모든 컨트롤러 앞에 둔다(결정 0093). */
@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(KakaoUnlinkProperties.class)
class AccountConfig implements WebMvcConfigurer {

    private final ConsentRequiredInterceptor consentRequired;

    AccountConfig(ConsentRequiredInterceptor consentRequired) {
        this.consentRequired = consentRequired;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(consentRequired);
    }
}
