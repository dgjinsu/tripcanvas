package com.tripcanvas.api.participant;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ParticipantRepository extends JpaRepository<Participant, UUID> {

    /** 내보낸 사람까지 모두. 들어온 순서(UUID v7)대로. */
    List<Participant> findByTrip_IdOrderByIdAsc(UUID tripId);

    /** 지금 여행에 있는 사람. 들어온 순서(UUID v7)대로. */
    List<Participant> findByTrip_IdAndRemovedAtIsNullOrderByIdAsc(UUID tripId);

    /** 여러 여행에 지금 있는 사람. 들어온 순서(UUID v7)대로. */
    List<Participant> findByTrip_IdInAndRemovedAtIsNullOrderByIdAsc(Collection<UUID> tripIds);

    /** 지금 여행에 있는 참여자. 내보냈으면 비어 있다. */
    Optional<Participant> findByIdAndTrip_IdAndRemovedAtIsNull(UUID id, UUID tripId);

    /** 참여자 토큰이 아직 쓸 수 있는지. 내보냈거나 여행을 지웠으면 {@code false}다(결정 0036). */
    boolean existsByIdAndTrip_IdAndRemovedAtIsNull(UUID id, UUID tripId);

    /** 나간 사람까지 이 여행의 참여자 행이 있는지. 여행에서 나가기의 토큰 확인이 쓴다(결정 0085). */
    boolean existsByIdAndTrip_Id(UUID id, UUID tripId);

    /** 나간 사람까지 이 여행의 참여자. */
    Optional<Participant> findByIdAndTrip_Id(UUID id, UUID tripId);

    /** 지금 여행에 있는 사람 수. 나간 사람과 내보낸 사람은 색을 차지하지 않아 세지 않는다(결정 0091). */
    long countByTrip_IdAndRemovedAtIsNull(UUID tripId);

    /** 지금 여행에 있는 사람이 이 색을 쓰는지. 나간 사람의 색은 다시 고를 수 있다(결정 0091). */
    boolean existsByTrip_IdAndColorAndRemovedAtIsNull(UUID tripId, String color);
}
