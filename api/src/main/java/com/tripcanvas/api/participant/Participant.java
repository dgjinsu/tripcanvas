package com.tripcanvas.api.participant;

import com.tripcanvas.api.trip.Trip;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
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

    protected Participant() {
    }

    public Participant(Trip trip, String nickname, String color, Long kakaoAccountId) {
        this.trip = trip;
        this.nickname = nickname;
        this.color = color;
        this.kakaoAccountId = kakaoAccountId;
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
}
