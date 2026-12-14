package com.tripcanvas.api.invite;

import com.tripcanvas.api.participant.ParticipantResponse;
import com.tripcanvas.api.trip.TripResponse;
import java.util.List;
import java.util.UUID;

/** {@code /api/invites}의 요청과 응답 모양(docs/architecture.md 'API > M2'). */
public final class InviteDtos {

    private InviteDtos() {
    }

    /** {@code GET /api/invites/{code}} 응답. 초대 화면에 보여 줄 것. */
    public record InviteResponse(TripResponse trip, InviteRole role, List<ParticipantResponse> participants,
            int pinCount) {
    }

    /**
     * {@code POST /api/invites/{code}/join} 요청.
     * 새로 들어오면 {@code nickname}과 {@code color}를, 다시 들어오면 {@code participantId}만 보낸다.
     */
    public record JoinRequest(String nickname, String color, UUID participantId) {
    }

    /** {@code POST /api/invites/{code}/join} 응답. */
    public record JoinResponse(UUID tripId, UUID participantId, InviteRole role, String participantToken) {
    }
}
