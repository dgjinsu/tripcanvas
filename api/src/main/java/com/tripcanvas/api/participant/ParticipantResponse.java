package com.tripcanvas.api.participant;

import java.util.List;
import java.util.UUID;

/**
 * 참여자 응답. {@code { "id", "nickname", "color", "owner", "removed" }}
 *
 * @param owner 여행을 만든 사람이면 {@code true}. 화면은 이것으로 만든 사람을 알아본다. 색으로 알아보지 않는다.
 * @param removed 만든 사람이 내보냈으면 {@code true}(결정 0036). 여행 화면이 남은 표와 핀의 이름을 찾을 때 쓴다.
 */
public record ParticipantResponse(UUID id, String nickname, String color, boolean owner, boolean removed) {

    /** 한 여행의 참여자들. {@code owner}는 그 여행의 {@code trip.created_by}다. */
    public static List<ParticipantResponse> listOf(List<Participant> participants, Participant owner) {
        // 지연 로딩 프록시라도 id는 DB를 읽지 않고 꺼낸다.
        UUID ownerId = owner == null ? null : owner.getId();
        return participants.stream()
                .map(participant -> new ParticipantResponse(participant.getId(), participant.getNickname(),
                        participant.getColor(), participant.getId().equals(ownerId), participant.isRemoved()))
                .toList();
    }
}
