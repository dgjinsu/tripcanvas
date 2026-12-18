package com.tripcanvas.api.extract;

import com.tripcanvas.api.auth.ParticipantToken;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.extract.PlaceExtractDtos.ExtractRequest;
import com.tripcanvas.api.extract.PlaceExtractDtos.ExtractResponse;
import com.tripcanvas.api.extract.PlaceExtractDtos.StatusResponse;
import com.tripcanvas.api.invite.InviteRole;
import com.tripcanvas.api.limit.RateLimitGroup;
import com.tripcanvas.api.limit.RateLimited;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * 붙여 넣은 단톡방 대화나 블로그 글에서 AI로 장소 이름을 뽑는다(2단계, 결정 0081). 아무것도 저장하지 않는다.
 *
 * <p>이름만 돌려준다. 위치 찾기와 후보 넣기는 화면이 '장소 이름 목록'을 붙여 넣었을 때처럼 한다(결정 0024, 0040).
 */
@RestController
class PlaceExtractController {

    static final int MAX_TEXT_LENGTH = 5_000;

    private final ClaudePlaceExtractor extractor;
    private final PlaceExtractDailyLimit dailyLimit;

    PlaceExtractController(ClaudePlaceExtractor extractor, PlaceExtractDailyLimit dailyLimit) {
        this.extractor = extractor;
        this.dailyLimit = dailyLimit;
    }

    /** 화면이 단추를 보일지 정한다. Anthropic을 부르지 않으므로 세지 않는다. */
    @GetMapping("/api/trips/{id}/candidates/extract")
    StatusResponse status(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        sameTrip(jwt, id);
        return new StatusResponse(extractor.enabled(), MAX_TEXT_LENGTH);
    }

    @PostMapping("/api/trips/{id}/candidates/extract")
    @RateLimited(RateLimitGroup.PLACE_EXTRACT)
    ExtractResponse extract(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
            @RequestBody ExtractRequest request) {
        ParticipantToken token = sameTrip(jwt, id);
        if (token.role() != InviteRole.EDIT) {
            throw new ApiException(ErrorCode.FORBIDDEN, "보기 권한으로는 후보를 모을 수 없다.");
        }
        if (!extractor.enabled()) {
            throw new ApiException(ErrorCode.AI_DISABLED, "AI 장소 뽑기가 꺼져 있다.");
        }
        String text = request == null ? null : request.text();
        if (text == null || text.isBlank()) {
            throw new ApiException(ErrorCode.VALIDATION, "text: 붙여 넣은 글이 비었다.");
        }
        if (text.length() > MAX_TEXT_LENGTH) {
            throw new ApiException(ErrorCode.VALIDATION, "text: 5,000자까지다.");
        }
        dailyLimit.spend();
        return new ExtractResponse(ExtractedNames.clean(extractor.extract(text), text));
    }

    private static ParticipantToken sameTrip(Jwt jwt, UUID id) {
        if (jwt == null) {
            throw new ApiException(ErrorCode.UNAUTHORIZED, "참여자 토큰을 보내야 한다.");
        }
        ParticipantToken token = ParticipantToken.from(jwt);
        if (!token.tripId().equals(id)) {
            throw new ApiException(ErrorCode.FORBIDDEN, "이 여행의 참여자 토큰이 아니다.");
        }
        return token;
    }
}
