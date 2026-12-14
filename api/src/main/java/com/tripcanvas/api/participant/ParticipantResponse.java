package com.tripcanvas.api.participant;

import java.util.UUID;

/** 참여자 응답. {@code { "id", "nickname", "color" }} */
public record ParticipantResponse(UUID id, String nickname, String color) {

    public static ParticipantResponse of(Participant participant) {
        return new ParticipantResponse(participant.getId(), participant.getNickname(), participant.getColor());
    }
}
