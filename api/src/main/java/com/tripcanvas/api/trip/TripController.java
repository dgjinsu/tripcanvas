package com.tripcanvas.api.trip;

import com.tripcanvas.api.account.AllowedBeforeConsent;
import com.tripcanvas.api.auth.KakaoAccount;
import com.tripcanvas.api.auth.ParticipantToken;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.invite.InviteRole;
import com.tripcanvas.api.participant.ParticipantResponse;
import com.tripcanvas.api.trip.TripDtos.TripRequest;
import com.tripcanvas.api.trip.TripDtos.CreateTripResponse;
import com.tripcanvas.api.trip.TripDtos.InviteCodesResponse;
import com.tripcanvas.api.trip.TripDtos.MyTrip;
import com.tripcanvas.api.trip.TripDtos.RenewInviteRequest;
import com.tripcanvas.api.trip.TripDtos.TokenResponse;
import jakarta.validation.Valid;
import java.net.URI;
import java.util.List;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.core.user.OAuth2User;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 여행 API. 세션(만든 사람)으로 부르는 것과 참여자 토큰으로 부르는 것이 섞여 있다.
 * 어느 쪽인지는 {@code SecurityConfig}가 경로로 정한다.
 */
@RestController
@RequestMapping("/api/trips")
class TripController {

    private final TripService service;

    TripController(TripService service) {
        this.service = service;
    }

    // --- 세션 ---

    @PostMapping
    ResponseEntity<CreateTripResponse> create(@AuthenticationPrincipal OAuth2User user,
            @Valid @RequestBody TripRequest request) {
        CreateTripResponse created = service.create(KakaoAccount.from(user), request);
        return ResponseEntity.created(URI.create("/api/trips/" + created.trip().id())).body(created);
    }

    /** 약관에 동의하기 전에도 부른다. 동의하지 않은 사람이 탈퇴하기 전에 지워질 여행을 본다(결정 0093). */
    @GetMapping
    @AllowedBeforeConsent
    List<MyTrip> listMine(@AuthenticationPrincipal OAuth2User user) {
        return service.listMine(KakaoAccount.from(user));
    }

    @PostMapping("/{id}/token")
    TokenResponse reissueToken(@AuthenticationPrincipal OAuth2User user, @PathVariable UUID id) {
        return new TokenResponse(service.reissueOwnerToken(KakaoAccount.from(user), id));
    }

    @GetMapping("/{id}/invites")
    InviteCodesResponse inviteCodes(@AuthenticationPrincipal OAuth2User user, @PathVariable UUID id) {
        return service.inviteCodes(KakaoAccount.from(user), id);
    }

    @PostMapping("/{id}/invites")
    InviteCodesResponse renewInvite(@AuthenticationPrincipal OAuth2User user, @PathVariable UUID id,
            @RequestBody RenewInviteRequest request) {
        return service.renewInvite(KakaoAccount.from(user), id, role(request.role()));
    }

    @DeleteMapping("/{id}/invites/{role}")
    InviteCodesResponse closeInvite(@AuthenticationPrincipal OAuth2User user, @PathVariable UUID id,
            @PathVariable String role) {
        return service.closeInvite(KakaoAccount.from(user), id, role(role));
    }

    @DeleteMapping("/{id}/participants/{participantId}")
    ResponseEntity<Void> removeParticipant(@AuthenticationPrincipal OAuth2User user, @PathVariable UUID id,
            @PathVariable UUID participantId) {
        service.removeParticipant(KakaoAccount.from(user), id, participantId);
        return ResponseEntity.noContent().build();
    }

    /** 여행을 보관한다(결정 0108). 이미 보관했으면 처음 보관한 시각 그대로다 */
    @PutMapping("/{id}/archive")
    TripResponse archive(@AuthenticationPrincipal OAuth2User user, @PathVariable UUID id) {
        return service.archive(KakaoAccount.from(user), id);
    }

    /** 보관을 되돌린다(결정 0108) */
    @DeleteMapping("/{id}/archive")
    TripResponse unarchive(@AuthenticationPrincipal OAuth2User user, @PathVariable UUID id) {
        return service.unarchive(KakaoAccount.from(user), id);
    }

    @DeleteMapping("/{id}")
    ResponseEntity<Void> delete(@AuthenticationPrincipal OAuth2User user, @PathVariable UUID id) {
        service.delete(KakaoAccount.from(user), id);
        return ResponseEntity.noContent().build();
    }

    // --- 참여자 토큰 ---

    @GetMapping("/{id}")
    TripResponse get(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return service.get(participant(jwt), id);
    }

    @PutMapping("/{id}")
    TripResponse update(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
            @Valid @RequestBody TripRequest request) {
        return service.update(participant(jwt), id, request);
    }

    @GetMapping("/{id}/participants")
    List<ParticipantResponse> participants(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return service.participants(participant(jwt), id);
    }

    /** 여행에서 나간다(결정 0085). 이미 나간 토큰도 같은 답이다 */
    @PostMapping("/{id}/leave")
    ResponseEntity<Void> leave(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        service.leave(participant(jwt), id);
        return ResponseEntity.noContent().build();
    }

    private static InviteRole role(String value) {
        return InviteRole.parse(value)
                .orElseThrow(() -> new ApiException(ErrorCode.VALIDATION, "role: EDIT이나 VIEW다."));
    }

    private static ParticipantToken participant(Jwt jwt) {
        if (jwt == null) {
            throw new ApiException(ErrorCode.UNAUTHORIZED, "참여자 토큰을 보내야 한다.");
        }
        return ParticipantToken.from(jwt);
    }
}
