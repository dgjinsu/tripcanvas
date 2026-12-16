package com.tripcanvas.api.preview;

import com.tripcanvas.api.auth.ParticipantToken;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.invite.InviteRole;
import com.tripcanvas.api.limit.RateLimitGroup;
import com.tripcanvas.api.limit.RateLimited;
import com.tripcanvas.api.preview.CandidateDtos.PreviewRequest;
import com.tripcanvas.api.preview.CandidateDtos.PreviewResponse;
import java.util.List;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * 붙여넣기로 후보 모으기(F-11)의 서버 쪽. 붙여 넣은 글을 후보 카드로 바꿔 돌려주고, 아무것도 저장하지 않는다.
 *
 * <p>참여자 토큰으로 부른다. 토큰의 여행이어야 하고 편집 권한이어야 한다. 후보 핀은 화면이 Yjs 문서에 직접 쓴다.
 * 위치 찾기(카카오 키워드 검색)는 화면이 {@code GET /api/places/search}로 따로 부른다(결정 0022).
 */
@RestController
class CandidatePreviewController {

    static final int MAX_TEXT_LENGTH = 10_000;
    static final int MAX_CANDIDATES = 20;

    private final LinkPreviewService service;

    CandidatePreviewController(LinkPreviewService service) {
        this.service = service;
    }

    @PostMapping("/api/trips/{id}/candidates/preview")
    @RateLimited(RateLimitGroup.PREVIEW)
    PreviewResponse preview(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
            @RequestBody PreviewRequest request) {
        if (jwt == null) {
            throw new ApiException(ErrorCode.UNAUTHORIZED, "참여자 토큰을 보내야 한다.");
        }
        ParticipantToken token = ParticipantToken.from(jwt);
        if (!token.tripId().equals(id)) {
            throw new ApiException(ErrorCode.FORBIDDEN, "이 여행의 참여자 토큰이 아니다.");
        }
        if (token.role() != InviteRole.EDIT) {
            throw new ApiException(ErrorCode.FORBIDDEN, "보기 권한으로는 후보를 모을 수 없다.");
        }
        String text = request == null ? null : request.text();
        if (text == null || text.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION, "text: 붙여 넣은 글이 비었다.");
        }
        if (text.length() > MAX_TEXT_LENGTH) {
            throw new ApiException(ErrorCode.VALIDATION, "text: 10,000자까지다.");
        }
        List<PastedText.Piece> pieces = PastedText.split(text);
        if (pieces.isEmpty()) {
            throw new ApiException(ErrorCode.VALIDATION, "text: 링크나 장소 이름이 없다.");
        }
        if (pieces.size() > MAX_CANDIDATES) {
            throw new ApiException(ErrorCode.VALIDATION, "text: 링크와 장소 이름은 한 번에 20개까지다.");
        }
        return new PreviewResponse(service.preview(pieces));
    }
}
