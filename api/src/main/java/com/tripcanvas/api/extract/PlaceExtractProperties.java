package com.tripcanvas.api.extract;

import java.net.URI;
import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 붙여 넣은 글에서 AI로 장소 이름 뽑기 설정({@code tripcanvas.place-extract}, 결정 0081).
 *
 * @param apiKey Anthropic API 키. 비어 있으면 기능이 꺼진다. 브라우저로 보내지 않는다
 * @param model 부를 Claude 모델 id. 구조화된 출력과 {@code effort}를 받는 모델이어야 한다
 * @param baseUrl Anthropic API 주소. 테스트는 가짜 서버로 바꾼다
 * @param timeout 한 번 부를 때 기다리는 시간. 넘으면 502 {@code AI_UNAVAILABLE}이다
 * @param dailyLimit 모든 사람을 합쳐 하루에 부르는 횟수. 넘으면 429 {@code AI_QUOTA_EXCEEDED}다
 */
@ConfigurationProperties("tripcanvas.place-extract")
record PlaceExtractProperties(String apiKey, String model, URI baseUrl, Duration timeout, int dailyLimit) {

    PlaceExtractProperties {
        if (model == null || model.isBlank()) {
            throw new IllegalArgumentException("tripcanvas.place-extract.model: 모델 id를 정한다.");
        }
        if (baseUrl == null || timeout == null || timeout.isNegative() || timeout.isZero()) {
            throw new IllegalArgumentException("tripcanvas.place-extract: base-url과 timeout을 정한다.");
        }
        if (dailyLimit < 1) {
            throw new IllegalArgumentException("tripcanvas.place-extract.daily-limit: 1 이상이다.");
        }
    }

    /** 키가 있어야 켠다. 키가 없는 개발 환경과 CI에서는 Anthropic을 부를 길이 없다. */
    boolean enabled() {
        return apiKey != null && !apiKey.isBlank();
    }

    /** 키를 로그에 남기지 않는다. */
    @Override
    public String toString() {
        return "PlaceExtractProperties[enabled=" + enabled() + ", model=" + model + ", baseUrl=" + baseUrl
                + ", timeout=" + timeout + ", dailyLimit=" + dailyLimit + "]";
    }
}
