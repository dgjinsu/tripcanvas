package com.tripcanvas.api.account;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 탈퇴한 사람의 카카오 앱 연결 끊기 설정({@code tripcanvas.kakao.unlink}, 결정 0089).
 *
 * @param baseUrl 카카오 사용자 API 주소. 테스트는 가짜 서버 주소로 바꾼다
 * @param adminKey {@code Authorization: KakaoAK {키}}에 넣는 어드민 키. 비어 있으면 끊기를 건너뛴다. 응답과 로그에 담지 않는다
 * @param timeout 연결과 응답을 기다리는 시간. 넘으면 실패로 보고 나중에 다시 한다
 * @param retryInterval 실패한 끊기를 다시 하는 주기
 */
@ConfigurationProperties("tripcanvas.kakao.unlink")
record KakaoUnlinkProperties(String baseUrl, String adminKey, Duration timeout, Duration retryInterval) {

    boolean configured() {
        return adminKey != null && !adminKey.isBlank();
    }

    /** 키가 로그에 찍히지 않게 숨긴다. */
    @Override
    public String toString() {
        return "KakaoUnlinkProperties[baseUrl=" + baseUrl + ", timeout=" + timeout
                + ", retryInterval=" + retryInterval + ", adminKey=***]";
    }
}
