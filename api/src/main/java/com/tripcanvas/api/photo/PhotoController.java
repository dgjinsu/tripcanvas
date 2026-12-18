package com.tripcanvas.api.photo;

import com.tripcanvas.api.auth.ParticipantToken;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.invite.InviteRole;
import com.tripcanvas.api.limit.RateLimitGroup;
import com.tripcanvas.api.limit.RateLimited;
import com.tripcanvas.api.photo.PhotoDtos.UploadedPhoto;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.time.Duration;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 사진 올리기와 보기(#21, 결정 0034). 둘 다 참여자 토큰으로 부르고, 토큰의 여행이 경로의 여행이어야 한다.
 *
 * <ul>
 *   <li>올리기는 편집 권한만 한다. 본문은 사진 바이트 그대로다(multipart가 아니다). 화면이 긴 변 2000px JPEG로 줄여 보낸다.
 *   <li>보기는 편집과 보기 권한 모두 한다. {@code <img>}는 토큰을 싣지 못하므로 화면이 받아 blob 주소로 그린다.
 * </ul>
 */
@RestController
class PhotoController {

    /** 사진은 바뀌지 않는다. 같은 주소는 늘 같은 파일이라 브라우저에 오래 둔다. 공유 캐시에는 두지 않는다. */
    private static final CacheControl PHOTO_CACHE = CacheControl.maxAge(Duration.ofDays(365)).cachePrivate()
            .immutable();

    private final PhotoService service;

    PhotoController(PhotoService service) {
        this.service = service;
    }

    @PostMapping("/api/trips/{id}/photos")
    @RateLimited(RateLimitGroup.PHOTO_UPLOAD)
    ResponseEntity<UploadedPhoto> upload(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
            HttpServletRequest request) throws IOException {
        ParticipantToken token = sameTrip(jwt, id);
        if (token.role() != InviteRole.EDIT) {
            throw new ApiException(ErrorCode.FORBIDDEN, "보기 권한으로는 사진을 올릴 수 없다.");
        }
        if (request.getContentLengthLong() > service.maxSize()) {
            throw service.tooLarge();
        }
        try (InputStream body = request.getInputStream()) {
            UploadedPhoto photo = service.upload(id, token.participantId(), body);
            return ResponseEntity.created(URI.create(photo.url())).body(photo);
        }
    }

    @GetMapping("/api/trips/{id}/photos/{photoId}")
    void view(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @PathVariable UUID photoId,
            HttpServletResponse response) throws IOException {
        sameTrip(jwt, id);
        service.send(id, photoId, PHOTO_CACHE, response);
    }

    private static ParticipantToken sameTrip(Jwt jwt, UUID tripId) {
        if (jwt == null) {
            throw new ApiException(ErrorCode.UNAUTHORIZED, "참여자 토큰을 보내야 한다.");
        }
        ParticipantToken token = ParticipantToken.from(jwt);
        if (!token.tripId().equals(tripId)) {
            throw new ApiException(ErrorCode.FORBIDDEN, "이 여행의 참여자 토큰이 아니다.");
        }
        return token;
    }
}
