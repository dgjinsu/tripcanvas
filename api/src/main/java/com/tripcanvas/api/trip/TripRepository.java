package com.tripcanvas.api.trip;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

public interface TripRepository extends JpaRepository<Trip, UUID> {

    /** 내가 만든 여행. id가 UUID v7이라 id 내림차순이 최근에 만든 순서다. */
    @Query("select t from Trip t join t.createdBy p where p.kakaoAccountId = :kakaoAccountId order by t.id desc")
    List<Trip> findAllCreatedBy(long kakaoAccountId);
}
