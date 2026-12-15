package com.tripcanvas.api.preview;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * 링크 미리보기 설정({@code tripcanvas.link-preview}).
 *
 * @param timeout 링크 하나를 읽는 데 쓰는 전체 시간. 리다이렉트와 DNS를 모두 포함한다. 넘으면 {@code FAILED}다
 * @param cacheTtl 읽은 미리보기를 다시 쓰는 기간
 */
@ConfigurationProperties("tripcanvas.link-preview")
record LinkPreviewProperties(Duration timeout, Duration cacheTtl) {
}
