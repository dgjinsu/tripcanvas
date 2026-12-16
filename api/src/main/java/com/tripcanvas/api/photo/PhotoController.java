package com.tripcanvas.api.photo;

import com.tripcanvas.api.auth.ParticipantToken;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.invite.InviteRole;
import com.tripcanvas.api.limit.RateLimitGroup;
import com.tripcanvas.api.limit.RateLimited;
import com.tripcanvas.api.photo.PhotoDtos.UploadedPhoto;
import com.tripcanvas.api.photo.PhotoService.StoredPhoto;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.time.Duration;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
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
        long max = service.maxSize();
        if (request.getContentLengthLong() > max) {
            throw service.tooLarge();
        }
        byte[] bytes;
        try (InputStream in = request.getInputStream()) {
            // Content-Length가 없거나 틀려도 상한 + 1바이트까지만 읽는다.
            bytes = in.readNBytes((int) max + 1);
        }
        UploadedPhoto photo = service.upload(id, token.participantId(), bytes);
        return ResponseEntity.created(URI.create(photo.url())).body(photo);
    }

    @GetMapping("/api/trips/{id}/photos/{photoId}")
    ResponseEntity<byte[]> view(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
            @PathVariable UUID photoId) {
        sameTrip(jwt, id);
        StoredPhoto photo = service.load(id, photoId);
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(photo.contentType()))
                .cacheControl(PHOTO_CACHE)
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.inline()
                        .filename(photoId + "." + PhotoType.fromContentType(photo.contentType()).extension)
                        .build().toString())
                // 주소를 직접 열어도 문서로 돌지 않게 한다. 형식은 올릴 때 바이트로 확인했다.
                .header("Content-Security-Policy", "default-src 'none'; sandbox")
                .body(photo.bytes());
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
