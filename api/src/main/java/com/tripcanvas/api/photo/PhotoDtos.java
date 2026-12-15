package com.tripcanvas.api.photo;

import java.util.UUID;

/** 사진 API의 응답 모양. docs/architecture.md 'API'의 M5와 같다. */
final class PhotoDtos {

    private PhotoDtos() {
    }

    /**
     * 올린 사진.
     *
     * @param url 사진 주소. 핀 페이지의 사진 블록에 이 값을 넣는다. 볼 때도 참여자 토큰이 필요하다
     * @param size 저장한 크기(바이트)
     * @param tripUsage 이 사진을 넣은 뒤 여행에 올린 사진 크기의 합
     * @param tripQuota 여행의 사진 용량 상한
     */
    record UploadedPhoto(UUID id, String url, long size, long tripUsage, long tripQuota) {
    }
}
