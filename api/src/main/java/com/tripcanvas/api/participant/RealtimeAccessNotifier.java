package com.tripcanvas.api.participant;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * 실시간 서버에 "이 여행의 연결을 다시 확인하라"고 알린다(결정 0036).
 *
 * <p>PostgreSQL {@code NOTIFY}를 쓴다. 채널은 {@value #CHANNEL}이다. payload는 둘 중 하나다.
 *
 * <ul>
 *   <li>{@code {여행 id}:{참여자 id}}: 그 참여자를 내보냈다.
 *   <li>{@code {여행 id}}: 여행을 지웠다.
 * </ul>
 *
 * <p>실시간 서버는 알림을 받으면 그 여행의 연결마다 {@code participant} 행을 다시 읽고, 없거나 내보낸 사람의 연결을 닫는다.
 * 알림은 부른 트랜잭션이 커밋될 때 나간다. 되돌리면 나가지 않는다.
 * 그래서 반드시 {@code @Transactional} 안에서 부른다.
 */
@Component
public class RealtimeAccessNotifier {

    /** 실시간 서버의 {@code realtime/src/access.ts}와 같은 이름이다. */
    public static final String CHANNEL = "tripcanvas_access";

    private final JdbcTemplate jdbc;

    RealtimeAccessNotifier(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    public void participantRemoved(UUID tripId, UUID participantId) {
        send(tripId + ":" + participantId);
    }

    public void tripDeleted(UUID tripId) {
        send(tripId.toString());
    }

    private void send(String payload) {
        // pg_notify는 void를 돌려준다. 결과는 읽지 않는다.
        jdbc.query("select pg_notify(?, ?)", rs -> null, CHANNEL, payload);
    }
}
