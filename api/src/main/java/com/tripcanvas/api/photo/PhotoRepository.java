package com.tripcanvas.api.photo;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

interface PhotoRepository extends JpaRepository<Photo, UUID> {

    Optional<Photo> findByIdAndTripId(UUID id, UUID tripId);

    /** 여행에 올린 사진 크기의 합(바이트). */
    @Query("select coalesce(sum(p.sizeBytes), 0) from Photo p where p.tripId = :tripId")
    long totalSize(UUID tripId);
}
