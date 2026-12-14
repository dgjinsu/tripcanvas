package com.tripcanvas.api.auth;

import com.tripcanvas.api.invite.InviteRole;
import java.util.UUID;
import org.springframework.security.oauth2.jwt.Jwt;

/**
 * 확인을 마친 참여자 토큰의 내용(결정 0014).
 *
 * @param participantId {@code sub}
 * @param tripId {@code trip}
 * @param role {@code role}
 */
public record ParticipantToken(UUID participantId, UUID tripId, InviteRole role) {

    public static ParticipantToken from(Jwt jwt) {
        return new ParticipantToken(
                UUID.fromString(jwt.getSubject()),
                UUID.fromString(jwt.getClaimAsString(ParticipantTokens.TRIP_CLAIM)),
                InviteRole.valueOf(jwt.getClaimAsString(ParticipantTokens.ROLE_CLAIM)));
    }
}
