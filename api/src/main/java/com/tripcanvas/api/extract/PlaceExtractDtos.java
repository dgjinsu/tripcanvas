package com.tripcanvas.api.extract;

import java.util.List;

/** {@code /api/trips/{id}/candidates/extract}의 요청·응답 모양(docs/architecture.md 'API > 2단계: AI로 장소 뽑기'). */
final class PlaceExtractDtos {

    private PlaceExtractDtos() {
    }

    /**
     * 기능을 쓸 수 있는지. 화면은 {@code enabled}가 아니면 단추를 감춘다.
     *
     * @param enabled 서버에 Anthropic API 키가 있다
     * @param maxLength 한 번에 보낼 수 있는 글자 수
     */
    record StatusResponse(boolean enabled, int maxLength) {
    }

    /** 붙여 넣은 대화나 글. 5,000자까지다. 저장하지 않는다. */
    record ExtractRequest(String text) {
    }

    /** 뽑은 장소 이름. 글에 나온 순서이고, 글에 그대로 있는 말만 있다. 20개까지다. */
    record ExtractResponse(List<String> names) {
    }
}
