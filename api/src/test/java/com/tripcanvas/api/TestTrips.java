package com.tripcanvas.api;

import com.tripcanvas.api.auth.ParticipantTokens;
import com.tripcanvas.api.invite.InviteRole;
import com.tripcanvas.api.participant.ParticipantColor;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 여행과 참여자 행을 SQL로 바로 넣고 참여자 토큰을 준다.
 *
 * <p>참여자 토큰은 DB에 그 참여자가 있어야 받아 준다(결정 0036). 여행 내용과 상관없는 테스트가 쓴다.
 * 여행 만들기 API를 거치지 않으므로 {@code trip.created_by}와 초대는 비어 있다.
 * {@link ApiIntegrationTest}가 빈으로 넣는다.
 */
public class TestTrips {

    private final JdbcTemplate jdbc;
    private final ParticipantTokens tokens;

    TestTrips(JdbcTemplate jdbc, ParticipantTokens tokens) {
        this.jdbc = jdbc;
        this.tokens = tokens;
    }

    /** 참여자 한 명. */
    public record Member(UUID tripId, UUID participantId, String token) {
    }

    /** 새 여행을 만든다. */
    public UUID newTrip() {
        UUID tripId = UUID.randomUUID();
        jdbc.update("insert into trip (id, title, start_date, end_date, region)"
                + " values (?, '테스트 여행', '2027-01-10', '2027-01-12', '부산')", tripId);
        return tripId;
    }

    /** 새 여행에 참여자 한 명을 넣고 그 사람의 토큰을 준다. */
    public Member newMember(InviteRole role) {
        return join(newTrip(), role);
    }

    /** 있는 여행에 참여자 한 명을 더 넣는다. 색은 아직 안 쓴 것을 고른다(6명까지). 행의 권한도 토큰과 같다(결정 0103). */
    public Member join(UUID tripId, InviteRole role) {
        int count = jdbc.queryForObject("select count(*) from participant where trip_id = ?", Integer.class, tripId);
        UUID participantId = UUID.randomUUID();
        jdbc.update("insert into participant (id, trip_id, nickname, color, role) values (?, ?, ?, ?, ?)",
                participantId, tripId, "참여자" + count, ParticipantColor.ALL.get(count), role.name());
        return new Member(tripId, participantId, tokens.issue(participantId, tripId, role));
    }

    /** 새 여행의 참여자 토큰. 여행은 상관없는 테스트가 쓴다. */
    public String token(InviteRole role) {
        return newMember(role).token();
    }
}
