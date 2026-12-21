package com.tripcanvas.api.push;

import java.util.Collection;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

/**
 * 웹 푸시 구독 {@code push_subscription}(V13, 결정 0092)을 SQL로 다룬다. 엔티티는 없다.
 *
 * <p>여행마다, 기기(푸시 주소)마다 한 줄이다. 여행을 지우면 DB가 지운다.
 * 참여자를 내보내거나 스스로 나가면 {@code TripService}가 같은 트랜잭션에서 {@link #deleteAllOf}를 부른다.
 */
@Component
public class PushSubscriptions {

    private final JdbcClient jdbc;

    PushSubscriptions(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    /**
     * 구독 한 줄.
     *
     * @param mentions 나를 불렀어요를 받는지
     * @param comments 새 댓글을 받는지
     */
    record Subscription(UUID participantId, String endpoint, String p256dh, String auth, boolean mentions,
            boolean comments) {
    }

    /**
     * 이 기기의 구독을 적는다. 같은 여행에 같은 기기의 줄이 있으면 이 참여자의 것으로 바꾼다.
     * 그 참여자가 지금 여행에 없으면 적지 않는다. 트랜잭션 안에서 {@link #keepNewest}와 함께 부른다.
     *
     * @return 적었으면 {@code true}
     */
    boolean save(UUID tripId, UUID participantId, String endpoint, String p256dh, String auth, boolean mentions,
            boolean comments) {
        return jdbc.sql("""
                        insert into push_subscription
                               (trip_id, endpoint, participant_id, p256dh, auth, mentions, comments)
                        select p.trip_id, :endpoint, p.id, :p256dh, :auth, :mentions, :comments
                          from participant p
                         where p.id = :participant and p.trip_id = :trip and p.removed_at is null
                        on conflict (trip_id, endpoint) do update
                           set participant_id = excluded.participant_id,
                               p256dh = excluded.p256dh,
                               auth = excluded.auth,
                               mentions = excluded.mentions,
                               comments = excluded.comments,
                               updated_at = now()
                        """)
                .param("trip", tripId)
                .param("participant", participantId)
                .param("endpoint", endpoint)
                .param("p256dh", p256dh)
                .param("auth", auth)
                .param("mentions", mentions)
                .param("comments", comments)
                .update() > 0;
    }

    /** 이 참여자의 기기를 최근에 적은 {@code max}대만 남긴다. */
    void keepNewest(UUID participantId, int max) {
        jdbc.sql("""
                        delete from push_subscription
                         where participant_id = :participant
                           and (trip_id, endpoint) not in (
                               select trip_id, endpoint
                                 from push_subscription
                                where participant_id = :participant
                                order by updated_at desc, created_at desc, endpoint
                                limit :max)
                        """)
                .param("participant", participantId)
                .param("max", max)
                .update();
    }

    /** 이 여행에서 이 기기의 구독을 지운다. 누구의 줄이든 지운다. 기기를 가진 사람이 끈 것이다. */
    void delete(UUID tripId, String endpoint) {
        jdbc.sql("delete from push_subscription where trip_id = ? and endpoint = ?")
                .params(tripId, endpoint)
                .update();
    }

    /** 이 푸시 주소의 구독을 모든 여행에서 지운다. 푸시 서비스가 404나 410으로 답했을 때다. */
    int deleteEndpoint(String endpoint) {
        return jdbc.sql("delete from push_subscription where endpoint = ?").param(endpoint).update();
    }

    /** 이 참여자의 구독을 모두 지운다. 내보내거나 스스로 나갈 때 같은 트랜잭션에서 부른다(결정 0092). */
    public void deleteAllOf(UUID participantId) {
        jdbc.sql("delete from push_subscription where participant_id = ?").param(participantId).update();
    }

    /** 이 여행에서 이 참여자들의 구독. */
    List<Subscription> of(UUID tripId, Collection<UUID> participantIds) {
        if (participantIds.isEmpty()) {
            return List.of();
        }
        return jdbc.sql("""
                        select participant_id, endpoint, p256dh, auth, mentions, comments
                          from push_subscription
                         where trip_id = :trip and participant_id in (:participants)
                        """)
                .param("trip", tripId)
                .param("participants", participantIds)
                .query((row, number) -> new Subscription(row.getObject("participant_id", UUID.class),
                        row.getString("endpoint"), row.getString("p256dh"), row.getString("auth"),
                        row.getBoolean("mentions"), row.getBoolean("comments")))
                .list();
    }
}
