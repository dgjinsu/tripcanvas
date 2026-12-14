package com.tripcanvas.api.trip;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.repository.Repository;

/** 읽기만 한다. 저장 메서드를 두지 않는다. */
public interface TripSummaryRepository extends Repository<TripSummary, UUID> {

    Optional<TripSummary> findById(UUID tripId);

    List<TripSummary> findByTripIdIn(Collection<UUID> tripIds);

    /** 행이 없으면 아직 저장하지 않은 여행이라 0이다. */
    default int pinCount(UUID tripId) {
        return findById(tripId).map(TripSummary::getPinCount).orElse(0);
    }
}
