package com.tripcanvas.api.recap;

import com.tripcanvas.api.auth.KakaoAccount;
import com.tripcanvas.api.limit.RateLimitGroup;
import com.tripcanvas.api.limit.RateLimited;
import com.tripcanvas.api.recap.RecapDtos.PublicRecap;
import com.tripcanvas.api.recap.RecapDtos.RecapContent;
import com.tripcanvas.api.recap.RecapDtos.RecapState;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import java.io.IOException;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * 여행 기록 공유(결정 0082).
 *
 * <ul>
 *   <li>{@code /api/trips/{id}/recap}: 만든 사람의 세션으로 상태를 보고, 올리고, 끈다.
 *   <li>{@code /api/recaps/{token}}: 링크를 가진 누구나 로그인 없이 본다. 주소마다 센다(결정 0045).
 * </ul>
 */
@RestController
class RecapController {

    /** 검색 엔진에 올리지 않는다. Nginx도 같은 머리글을 붙이지만 개발 서버에는 Nginx가 없다. */
    static final String ROBOTS = "noindex, nofollow, noarchive";

    private final RecapService service;

    RecapController(RecapService service) {
        this.service = service;
    }

    // --- 세션 ---

    @GetMapping("/api/trips/{id}/recap")
    RecapState state(@AuthenticationPrincipal OAuth2User user, @PathVariable UUID id) {
        return service.state(KakaoAccount.from(user), id);
    }

    @PutMapping("/api/trips/{id}/recap")
    RecapState publish(@AuthenticationPrincipal OAuth2User user, @PathVariable UUID id,
            @Valid @RequestBody RecapContent content) {
        return service.publish(KakaoAccount.from(user), id, content);
    }

    @DeleteMapping("/api/trips/{id}/recap")
    ResponseEntity<Void> close(@AuthenticationPrincipal OAuth2User user, @PathVariable UUID id) {
        service.close(KakaoAccount.from(user), id);
        return ResponseEntity.noContent().build();
    }

    // --- 로그인 없음 ---

    @GetMapping("/api/recaps/{token}")
    @RateLimited(RateLimitGroup.RECAP)
    ResponseEntity<PublicRecap> view(@PathVariable String token) {
        PublicRecap recap = service.view(token);
        return ResponseEntity.ok()
                .cacheControl(RecapService.NO_STORE)
                .header("X-Robots-Tag", ROBOTS)
                .body(recap);
    }

    @GetMapping("/api/recaps/{token}/photos/{photoId}")
    @RateLimited(RateLimitGroup.RECAP_PHOTO)
    void photo(@PathVariable String token, @PathVariable UUID photoId, HttpServletResponse response)
            throws IOException {
        response.setHeader("X-Robots-Tag", ROBOTS);
        service.sendPhoto(token, photoId, response);
    }
}
