package com.tripcanvas.api.invite;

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

/** 초대 링크. */
@Entity
@Table(name = "invite")
public class Invite {

    @Id
    @UuidGenerator(style = UuidGenerator.Style.VERSION_7)
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "trip_id", nullable = false)
    private Trip trip;

    /** 초대 링크에 들어가는 값. */
    @Column(nullable = false, unique = true, length = 64)
    private String token;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 8)
    private InviteRole role;

    /** 비어 있으면 만료되지 않는다. */
    @Column(name = "expires_at")
    private Instant expiresAt;

    protected Invite() {
    }

    public Invite(Trip trip, String token, InviteRole role, Instant expiresAt) {
        this.trip = trip;
        this.token = token;
        this.role = role;
        this.expiresAt = expiresAt;
    }

    public UUID getId() {
        return id;
    }

    public Trip getTrip() {
        return trip;
    }

    public String getToken() {
        return token;
    }

    public InviteRole getRole() {
        return role;
    }

    public Instant getExpiresAt() {
        return expiresAt;
    }

    public void setExpiresAt(Instant expiresAt) {
        this.expiresAt = expiresAt;
    }

    /** 만료일이 비어 있으면 만료되지 않는다. 만료일이 되는 순간부터 만료다. */
    public boolean isExpiredAt(Instant now) {
        return expiresAt != null && !expiresAt.isAfter(now);
    }
}
