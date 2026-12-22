package com.tripcanvas.api.participant;

import com.tripcanvas.api.invite.InviteRole;
import com.tripcanvas.api.trip.Trip;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.UuidGenerator;

/** 여행에 들어온 사람. id는 Yjs 문서의 투표 키 {@code {핀 id}:{참여자 id}}에 쓰인다. */
@Entity
@Table(name = "participant")
public class Participant {

    @Id
    @UuidGenerator(style = UuidGenerator.Style.VERSION_7)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "trip_id", nullable = false)
    private Trip trip;

    @Column(nullable = false, length = 30)
    private String nickname;

    /** {@code #RRGGBB} */
    @Column(nullable = false, length = 7)
    private String color;

    @Column(name = "last_seen_at")
    private Instant lastSeenAt;

    /** 카카오 회원번호. 로그인한 사람만 있다. */
    @Column(name = "kakao_account_id")
    private Long kakaoAccountId;

    /**
     * 만든 사람이 내보냈거나 스스로 나간 시각. 비어 있으면 여행에 있다(결정 0036, 0085).
     * 행은 지우지 않는다. 표와 핀에 남은 참여자 id의 이름을 찾아야 한다(결정 0008).
     */
    @Column(name = "removed_at")
    private Instant removedAt;

    /**
     * 편집 링크로 들어온 적이 있으면 {@code EDIT}, 보기 링크로만 들어왔으면 {@code VIEW}다(결정 0103).
     * 지금 기기의 토큰 권한이 아니다. 화면은 {@code VIEW}인 사람을 준비물과 가계부의 인원에서 뺀다.
     *
     * <p>올리기만 하므로 엔티티로는 고치지 않는다. 다른 고치기가 읽어 둔 옛 값을 다시 써서 내려가지 않게 한다.
     * 올리기는 {@link ParticipantRepository#raiseToEdit}이 SQL 한 문장으로 한다.
     */
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 8, updatable = false)
    private InviteRole role;

    protected Participant() {
    }

    public Participant(Trip trip, String nickname, String color, Long kakaoAccountId, InviteRole role) {
        this.trip = trip;
        this.nickname = nickname;
        this.color = color;
        this.kakaoAccountId = kakaoAccountId;
        this.role = role;
    }

    public UUID getId() {
        return id;
    }

    public Trip getTrip() {
        return trip;
    }

    public String getNickname() {
        return nickname;
    }

    public String getColor() {
        return color;
    }

    public Instant getLastSeenAt() {
        return lastSeenAt;
    }

    public void setLastSeenAt(Instant lastSeenAt) {
        this.lastSeenAt = lastSeenAt;
    }

    public Long getKakaoAccountId() {
        return kakaoAccountId;
    }

    public Instant getRemovedAt() {
        return removedAt;
    }

    public InviteRole getRole() {
        return role;
    }

    public boolean isRemoved() {
        return removedAt != null;
    }

    /**
     * 여행에서 내보낸다. 스스로 나가도 같다(결정 0085).
     * 그 색은 새 참여자가 고를 수 있다(결정 0091). 화면은 남은 표와 글의 이 사람을 회색으로 그린다.
     */
    public void remove(Instant now) {
        this.removedAt = now;
    }
}
