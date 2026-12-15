package com.tripcanvas.api.participant;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ParticipantRepository extends JpaRepository<Participant, UUID> {

    /** 들어온 순서(UUID v7)대로. */
    List<Participant> findByTrip_IdOrderByIdAsc(UUID tripId);

    /** 여러 여행의 참여자. 들어온 순서(UUID v7)대로. */
    List<Participant> findByTrip_IdInOrderByIdAsc(Collection<UUID> tripIds);

    Optional<Participant> findByIdAndTrip_Id(UUID id, UUID tripId);

    long countByTrip_Id(UUID tripId);

    boolean existsByTrip_IdAndColor(UUID tripId, String color);
}
