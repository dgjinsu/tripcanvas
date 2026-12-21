package com.tripcanvas.api.push;

import com.tripcanvas.api.auth.ParticipantToken;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.limit.RateLimitGroup;
import com.tripcanvas.api.limit.RateLimited;
import com.tripcanvas.api.push.PushDtos.CommentNotificationRequest;
import com.tripcanvas.api.push.PushDtos.PushKeyResponse;
import com.tripcanvas.api.push.PushDtos.SubscriptionRequest;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * 웹 푸시로 보내는 댓글 알림(결정 0092).
 *
 * <ul>
 *   <li>{@code GET /api/push/key}: 로그인 없이 부른다. 설정 값을 그대로 주므로 세지 않는다.
 *   <li>{@code PUT /api/trips/{id}/push-subscription}: 이 기기의 알림 켜고 끄기. 편집과 보기 권한 모두 부른다.
 *   <li>{@code POST /api/trips/{id}/comment-notifications}: 댓글을 쓴 화면이 알림을 부탁한다. 편집 권한만 부른다.
 *       202로 바로 답하고 푸시는 뒤에서 보낸다.
 * </ul>
 */
@RestController
class PushController {

    private final PushService service;

    PushController(PushService service) {
        this.service = service;
    }

    @GetMapping("/api/push/key")
    PushKeyResponse key() {
        return new PushKeyResponse(service.publicKey());
    }

    @PutMapping("/api/trips/{id}/push-subscription")
    ResponseEntity<Void> subscribe(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
            @RequestBody(required = false) SubscriptionRequest request) {
        service.subscribe(participant(jwt), id, request);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/api/trips/{id}/comment-notifications")
    @RateLimited(RateLimitGroup.PUSH)
    ResponseEntity<Void> notifyComment(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
            @RequestBody(required = false) CommentNotificationRequest request) {
        service.notifyComment(participant(jwt), id, request);
        return ResponseEntity.accepted().build();
    }

    private static ParticipantToken participant(Jwt jwt) {
        if (jwt == null) {
            throw new ApiException(ErrorCode.UNAUTHORIZED, "참여자 토큰을 보내야 한다.");
        }
        return ParticipantToken.from(jwt);
    }
}
