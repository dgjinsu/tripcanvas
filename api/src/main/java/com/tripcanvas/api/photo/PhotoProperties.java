package com.tripcanvas.api.photo;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.util.unit.DataSize;

/**
 * 사진 설정({@code tripcanvas.photos}). 저장소 값은 루트 {@code .env}의 {@code S3_*}에서 온다(결정 0034).
 *
 * @param endpoint S3 호환 저장소 주소. 비어 있으면 사진을 올리거나 볼 수 없고 502 {@code STORAGE_UNAVAILABLE}이다
 * @param region 서명에 쓰는 지역. RustFS와 MinIO는 아무 값이나 받는다. R2는 {@code auto}다
 * @param bucket 사진을 넣는 버킷. 없으면 처음 쓸 때 만든다
 * @param accessKeyId 접근 키
 * @param secretAccessKey 비밀 키
 * @param maxSize 사진 한 장의 상한. 화면이 긴 변 2000px로 줄여 올리므로 보통 1MB 안팎이다
 * @param tripQuota 여행 하나에 올릴 수 있는 사진 크기의 합
 * @param totalQuota 모든 여행의 사진 크기의 합. 지운 여행의 아직 지우지 않은 파일도 센다. 서버 디스크에 맞춘다(결정 0053)
 * @param timeout 저장소에 연결하고 답을 받는 시간
 * @param cleanupDelay 여행을 지운 뒤 파일을 지우기까지 기다리는 시간. 올리기 하나가 걸리는 시간보다 훨씬 길어야 한다(결정 0042)
 * @param cleanupInterval 지운 여행의 파일을 정리하는 주기. 실패하면 이만큼 뒤에 다시 한다
 */
@ConfigurationProperties("tripcanvas.photos")
record PhotoProperties(
        String endpoint,
        String region,
        String bucket,
        String accessKeyId,
        String secretAccessKey,
        DataSize maxSize,
        DataSize tripQuota,
        DataSize totalQuota,
        Duration timeout,
        Duration cleanupDelay,
        Duration cleanupInterval) {

    PhotoProperties {
        // 루트 .env에 이름만 있고 값이 비면 null로 온다. 상한 없이 돌지 않게 뜰 때 멈춘다.
        if (totalQuota == null || totalQuota.toBytes() <= 0) {
            throw new IllegalArgumentException("PHOTO_TOTAL_QUOTA: 10GB처럼 0보다 큰 크기를 넣는다.");
        }
    }

    boolean storageConfigured() {
        return notBlank(endpoint) && notBlank(bucket) && notBlank(accessKeyId) && notBlank(secretAccessKey);
    }

    private static boolean notBlank(String value) {
        return value != null && !value.isBlank();
    }
}
