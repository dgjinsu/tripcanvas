package com.tripcanvas.api.trip;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

public interface TripRepository extends JpaRepository<Trip, UUID> {

    /** 내가 만든 여행. id가 UUID v7이라 id 내림차순이 최근에 만든 순서다. */
    @Query("select t from Trip t join t.createdBy p where p.kakaoAccountId = :kakaoAccountId order by t.id desc")
    List<Trip> findAllCreatedBy(long kakaoAccountId);

    /** 이 사람이 만든 여행의 수. */
    @Query("select count(t) from Trip t join t.createdBy p where p.kakaoAccountId = :kakaoAccountId")
    long countCreatedBy(long kakaoAccountId);

    /**
     * 여행 행을 지운다. 참여자, 초대, 여행 요약, Yjs 저장본은 DB의 {@code on delete cascade}가 함께 지운다(결정 0036).
     * 엔티티를 거치지 않고 SQL 한 줄로 지운다. 서로를 가리키는 여행과 만든 사람을 Hibernate가 따로 다루지 않게 한다.
     */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("delete from Trip t where t.id = :id")
    int deleteTrip(UUID id);
}
