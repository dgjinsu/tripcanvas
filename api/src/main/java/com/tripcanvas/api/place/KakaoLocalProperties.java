package com.tripcanvas.api.place;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 카카오 로컬 API를 부르는 설정({@code tripcanvas.kakao.local}).
 *
 * @param baseUrl 카카오 로컬 API 주소. 테스트는 가짜 서버 주소로 바꾼다
 * @param timeout 연결과 응답을 기다리는 시간. 넘으면 502 {@code KAKAO_UNAVAILABLE}이다
 * @param restApiKey {@code Authorization: KakaoAK {키}}에 넣는 REST API 키. 응답과 로그에 담지 않는다
 */
@ConfigurationProperties("tripcanvas.kakao.local")
record KakaoLocalProperties(String baseUrl, Duration timeout, String restApiKey) {

    /** 키가 로그에 찍히지 않게 숨긴다. */
    @Override
    public String toString() {
        return "KakaoLocalProperties[baseUrl=" + baseUrl + ", timeout=" + timeout + ", restApiKey=***]";
    }
}
