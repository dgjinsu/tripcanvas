package com.tripcanvas.api.invite;

import com.tripcanvas.api.auth.ParticipantTokens;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.invite.InviteDtos.InviteResponse;
import com.tripcanvas.api.invite.InviteDtos.JoinRequest;
import com.tripcanvas.api.invite.InviteDtos.JoinResponse;
import com.tripcanvas.api.participant.Participant;
import com.tripcanvas.api.participant.ParticipantColor;
import com.tripcanvas.api.participant.ParticipantRepository;
import com.tripcanvas.api.participant.ParticipantResponse;
import com.tripcanvas.api.trip.Trip;
import com.tripcanvas.api.trip.TripResponse;
import com.tripcanvas.api.trip.TripSummaryRepository;
import java.time.Instant;
import java.util.List;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class InviteService {

    static final int NICKNAME_MAX = 30;

    private final InviteRepository invites;
    private final ParticipantRepository participants;
    private final TripSummaryRepository summaries;
    private final ParticipantTokens tokens;

    InviteService(InviteRepository invites, ParticipantRepository participants, TripSummaryRepository summaries,
            ParticipantTokens tokens) {
        this.invites = invites;
        this.participants = participants;
        this.summaries = summaries;
        this.tokens = tokens;
    }

    /** 초대 화면 정보: 여행, 이 링크의 권한, 참여자, 장소 수. 내보낸 사람은 목록에서 뺀다(결정 0036). */
    @Transactional(readOnly = true)
    public InviteResponse view(String code) {
        Invite invite = openInvite(code);
        Trip trip = invite.getTrip();
        List<ParticipantResponse> members = ParticipantResponse.listOf(
                participants.findByTrip_IdAndRemovedAtIsNullOrderByIdAsc(trip.getId()), trip.getCreatedBy());
        return new InviteResponse(TripResponse.of(trip), invite.getRole(), members, summaries.pinCount(trip.getId()));
    }

    /**
     * 새 참여자로 들어오거나, 고른 기존 참여자로 다시 들어온다(결정 0009).
     * 어느 쪽이든 권한은 이번에 연 링크를 따른다.
     */
    @Transactional
    public JoinResponse join(String code, JoinRequest request) {
        Invite invite = openInvite(code);
        Trip trip = invite.getTrip();
        Participant participant = request.participantId() != null
                ? rejoin(trip, request)
                : joinAsNew(trip, request);
        String token = tokens.issue(participant.getId(), trip.getId(), invite.getRole());
        return new JoinResponse(trip.getId(), participant.getId(), invite.getRole(), token);
    }

    private Participant rejoin(Trip trip, JoinRequest request) {
        if (request.nickname() != null || request.color() != null) {
            throw validation("다시 들어올 때는 participantId만 보낸다.");
        }
        // 내보낸 참여자는 고를 수 없다(결정 0036). 링크가 있으면 새 참여자로는 들어온다.
        Participant participant = participants.findByIdAndTrip_IdAndRemovedAtIsNull(request.participantId(),
                        trip.getId())
                .orElseThrow(() -> new ApiException(ErrorCode.NOT_FOUND, "이 여행의 참여자가 아니다."));
        Participant owner = trip.getCreatedBy();
        if (owner != null && owner.getId().equals(participant.getId())) {
            throw new ApiException(ErrorCode.FORBIDDEN, "만든 사람은 카카오 로그인으로 들어온다.");
        }
        return participant;
    }

    private Participant joinAsNew(Trip trip, JoinRequest request) {
        String nickname = request.nickname() == null ? "" : request.nickname().strip();
        if (nickname.isEmpty() || nickname.length() > NICKNAME_MAX) {
            throw validation("nickname: 1~30자로 쓴다.");
        }
        // PostgreSQL의 text는 U+0000을 담지 못한다. 그대로 두면 저장 오류가 "이미 쓰는 색"으로 나간다.
        if (nickname.indexOf('\0') >= 0) {
            throw validation("nickname: 쓸 수 없는 글자가 있다.");
        }
        String color = ParticipantColor.normalize(request.color())
                .orElseThrow(() -> validation("color: 참여자 색 6개 중 하나다."));
        // 지금 있는 사람만 색을 차지한다. 나간 사람과 내보낸 사람의 색은 다시 고를 수 있다(결정 0091).
        if (participants.countByTrip_IdAndRemovedAtIsNull(trip.getId()) >= ParticipantColor.ALL.size()) {
            throw noColorLeft();
        }
        if (participants.existsByTrip_IdAndColorAndRemovedAtIsNull(trip.getId(), color)) {
            throw colorTaken();
        }
        try {
            return participants.saveAndFlush(new Participant(trip, nickname, color, null));
        } catch (DataIntegrityViolationException e) {
            // 같은 색으로 동시에 들어왔다. 지금 있는 사람의 (trip_id, color) 유니크 인덱스가 막았다(V12).
            // 색이 6개라서 이 인덱스가 지금 있는 사람을 6명으로 묶는다.
            throw colorTaken();
        }
    }

    /** 있고 만료되지 않은 초대. 없으면 404, 만료면 410. */
    private Invite openInvite(String code) {
        Invite invite = invites.findByToken(code)
                .orElseThrow(() -> new ApiException(ErrorCode.NOT_FOUND, "초대가 없다."));
        if (invite.isExpiredAt(Instant.now())) {
            throw new ApiException(ErrorCode.INVITE_EXPIRED, "초대 링크가 만료되었다.");
        }
        return invite;
    }

    private static ApiException validation(String detail) {
        return new ApiException(ErrorCode.VALIDATION, detail);
    }

    private static ApiException colorTaken() {
        return new ApiException(ErrorCode.COLOR_TAKEN, "이 여행에서 이미 쓰는 색이다.");
    }

    private static ApiException noColorLeft() {
        return new ApiException(ErrorCode.NO_COLOR_LEFT, "색 6개를 모두 써서 새 참여자를 받을 수 없다.");
    }
}
