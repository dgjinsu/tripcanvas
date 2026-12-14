package com.tripcanvas.api.trip;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.UUID;
import org.hibernate.annotations.Immutable;

/** 여행 요약(결정 0010). 실시간 서버가 쓰고 API 서버는 읽기만 한다. */
@Entity
@Immutable
@Table(name = "trip_summary")
public class TripSummary {

    @Id
    @Column(name = "trip_id")
    private UUID tripId;

    @Column(name = "pin_count", nullable = false)
    private int pinCount;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected TripSummary() {
    }

    public UUID getTripId() {
        return tripId;
    }

    public int getPinCount() {
        return pinCount;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}
