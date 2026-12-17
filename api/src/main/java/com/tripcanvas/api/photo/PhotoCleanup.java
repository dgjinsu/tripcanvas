package com.tripcanvas.api.photo;

import com.tripcanvas.api.photo.PhotoStorage.StorageException;
import java.time.Duration;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 지운 여행의 사진 파일을 저장소에서 지운다(결정 0042). 할 일은 {@code trip_photo_cleanup} 테이블에 있다(V6).
 *
 * <p>여행을 지우는 트랜잭션은 {@link #schedule}로 한 줄을 적기만 하고 저장소를 부르지 않는다. 그래서 되돌리면 할 일도 사라지고,
 * 저장소가 꺼져 있어도 여행은 지워진다. 파일은 {@link #run}이 나중에 지운다. 다 지운 뒤에만 줄을 없애므로 서버가 중간에 꺼져도 다시 한다.
 *
 * <p>여행을 지운 뒤 {@code cleanup-delay}가 지나야 지운다. 지우기와 겹친 올리기가 늦게 넣은 파일까지 한 번에 지우고,
 * 매일 백업이 덤프를 뜬 뒤 사진을 받는 동안 파일이 사라지지 않게 한다.
 */
@Component
public class PhotoCleanup {

    private static final Logger log = LoggerFactory.getLogger(PhotoCleanup.class);

    private final PhotoStorage storage;
    private final JdbcClient jdbc;
    private final Duration delay;
    private final Duration interval;

    PhotoCleanup(PhotoStorage storage, JdbcClient jdbc, PhotoProperties properties) {
        this.storage = storage;
        this.jdbc = jdbc;
        this.delay = properties.cleanupDelay();
        this.interval = properties.cleanupInterval();
    }

    /**
     * 이 여행의 파일을 지울 일을 적는다. 반드시 여행을 지우는 {@code @Transactional} 안에서, 여행 행을 지우기 전에 부른다.
     *
     * <p>사진 크기의 합도 적는다. 파일을 지울 때까지 저장소 전체 상한에 센다(결정 0053). 여행 행을 먼저 잠가서,
     * 겹친 올리기가 넣은 사진이 합에서 빠지지 않게 한다.
     */
    public void schedule(UUID tripId) {
        jdbc.sql("select id from trip where id = ? for update").param(tripId).query(UUID.class).optional();
        jdbc.sql("""
                        insert into trip_photo_cleanup (trip_id, run_after, size_bytes)
                        values (:tripId, now() + :delay * interval '1 millisecond',
                                (select coalesce(sum(size_bytes), 0) from photo where trip_id = :tripId))
                        on conflict (trip_id) do update
                           set deleted_at = excluded.deleted_at,
                               run_after = excluded.run_after,
                               size_bytes = excluded.size_bytes
                        """)
                .param("tripId", tripId)
                .param("delay", delay.toMillis())
                .update();
    }

    /**
     * 때가 된 여행의 파일을 지운다. 저장소가 실패하면 그 여행을 뒤로 미루고 이번에는 그만둔다.
     * 다음에는 다른 여행이 먼저라, 한 여행이 계속 실패해도 나머지는 지워진다.
     */
    @Scheduled(initialDelayString = "${tripcanvas.photos.cleanup-interval}",
            fixedDelayString = "${tripcanvas.photos.cleanup-interval}")
    void run() {
        Optional<UUID> due = nextDue();
        while (due.isPresent()) {
            UUID tripId = due.get();
            try {
                int deleted = storage.deleteTrip(tripId);
                jdbc.sql("delete from trip_photo_cleanup where trip_id = ?").param(tripId).update();
                log.info("지운 여행의 사진 파일 {}개를 지웠다: {}", deleted, tripId);
            } catch (StorageException e) {
                postpone(tripId);
                log.warn("지운 여행의 사진 파일을 지우지 못했다. 나중에 다시 한다: {} ({})", tripId, e.getMessage());
                return;
            }
            due = nextDue();
        }
    }

    /** 여행 행이 남아 있으면 고르지 않는다. 손으로 되살린 여행의 사진을 지우지 않게 한 번 더 막는다. */
    private Optional<UUID> nextDue() {
        return jdbc.sql("""
                        select c.trip_id
                          from trip_photo_cleanup c
                         where c.run_after <= now()
                           and not exists (select 1 from trip t where t.id = c.trip_id)
                         order by c.run_after, c.trip_id
                         limit 1
                        """)
                .query(UUID.class)
                .optional();
    }

    private void postpone(UUID tripId) {
        jdbc.sql("""
                        update trip_photo_cleanup
                           set run_after = now() + :interval * interval '1 millisecond'
                         where trip_id = :tripId
                        """)
                .param("interval", interval.toMillis())
                .param("tripId", tripId)
                .update();
    }
}
