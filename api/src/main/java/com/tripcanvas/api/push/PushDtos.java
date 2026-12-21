package com.tripcanvas.api.push;

import java.util.List;

/**
 * 웹 푸시(결정 0092)의 요청과 응답 모양.
 *
 * <p>입력은 권한을 본 뒤 {@code PushService}가 확인한다. 권한보다 입력 오류가 먼저 나오지 않게 Bean Validation을 쓰지 않는다.
 */
public final class PushDtos {

    private PushDtos() {
    }

    /**
     * {@code GET /api/push/key}의 응답.
     *
     * @param publicKey VAPID 공개 키(끝의 {@code =} 없는 base64url). 푸시가 꺼져 있으면 {@code null}이다
     */
    public record PushKeyResponse(String publicKey) {
    }

    /**
     * {@code PUT /api/trips/{id}/push-subscription}의 요청. 브라우저의 {@code PushSubscription.toJSON()}에 두 종류의 켜고 끔을 더했다.
     *
     * @param endpoint 푸시 주소
     * @param keys 기기의 공개 키와 인증 값. 둘 다 끌 때는 없어도 된다
     * @param mentions 나를 불렀어요를 받는지
     * @param comments 새 댓글을 받는지. 둘 다 {@code false}면 이 기기의 구독을 지운다
     */
    public record SubscriptionRequest(String endpoint, SubscriptionKeys keys, Boolean mentions, Boolean comments) {
    }

    /**
     * @param p256dh 기기의 P-256 공개 키(65바이트)의 base64url
     * @param auth 인증 값(16바이트)의 base64url
     */
    public record SubscriptionKeys(String p256dh, String auth) {
    }

    /**
     * {@code POST /api/trips/{id}/comment-notifications}의 요청. 화면이 댓글을 문서에 쓴 뒤 보낸다.
     *
     * @param pinId 댓글이 달린 핀
     * @param commentId 댓글
     * @param place 장소 이름. 사람이 쓴 이름이나 검색어다. 비면 "이름 없는 장소"다
     * @param text 댓글 글. {@code <@참여자 id>}는 서버가 {@code @이름}으로 바꾼다
     * @param mentions 글에서 부른 참여자 id
     * @param followers 장소를 넣은 사람과 그 장소에 댓글을 쓴 적 있는 사람의 참여자 id
     */
    public record CommentNotificationRequest(String pinId, String commentId, String place, String text,
            List<String> mentions, List<String> followers) {
    }
}
