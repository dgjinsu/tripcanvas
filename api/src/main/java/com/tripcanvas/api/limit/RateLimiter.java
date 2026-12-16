package com.tripcanvas.api.limit;

import com.tripcanvas.api.limit.RateLimitProperties.Limit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.LongSupplier;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 호출 수를 메모리에 센다(결정 0045). 서버가 한 대라 DB나 Redis를 쓰지 않는다. 서버가 다시 뜨면 처음부터 센다.
 *
 * <p>키마다 <b>쓴 양이 모두 다시 채워지는 때</b> 하나만 적는다. 부를 때마다 그때를 한 번만큼 뒤로 미루고,
 * 지금부터 그때까지가 {@code capacity}번만큼을 넘으면 막는다. 그때가 지난 키는 한 번도 안 부른 것과 같아서 지운다.
 * 막힌 호출은 세지 않는다. 그래서 계속 두드려도 풀리는 때가 늦어지지 않는다.
 */
@Component
class RateLimiter {

    /** 무엇을 세는가. */
    enum Scope {
        PERSON("person"), ADDRESS("address");

        private final String label;

        Scope(String label) {
            this.label = label;
        }

        String label() {
            return label;
        }
    }

    /** 세는 단위. {@code who}는 참여자 id나 접속한 주소다. */
    record Key(RateLimitGroup group, Scope scope, String who) {
    }

    /** 이번 호출이 지켜야 할 제한 하나. */
    record Charge(Key key, Limit limit) {
    }

    /** 막았다. {@code retryAfterSeconds}초 뒤에 한 번 부를 수 있다. */
    record Rejection(Scope scope, long retryAfterSeconds) {
    }

    private final LongSupplier nanoTime;
    private final Map<Key, Long> fullAt = new HashMap<>();

    @Autowired
    RateLimiter() {
        this(System::nanoTime);
    }

    RateLimiter(LongSupplier nanoTime) {
        this.nanoTime = nanoTime;
    }

    /**
     * 모든 제한에 자리가 있으면 하나씩 쓴다. 하나라도 없으면 아무것도 쓰지 않고, 가장 오래 기다려야 하는 것을 돌려준다.
     * 확인과 쓰기를 한 잠금 안에서 하므로 동시에 불러도 {@code capacity}를 넘지 않는다.
     */
    synchronized Optional<Rejection> spend(List<Charge> charges) {
        long now = nanoTime.getAsLong();
        Scope blockedBy = null;
        long wait = 0;
        for (Charge charge : charges) {
            long perCall = charge.limit().nanosPerCall();
            long over = pending(charge.key(), now) - (charge.limit().capacity() - 1) * perCall;
            if (over > wait) {
                wait = over;
                blockedBy = charge.key().scope();
            }
        }
        if (blockedBy != null) {
            return Optional.of(new Rejection(blockedBy, Math.ceilDiv(wait, 1_000_000_000L)));
        }
        for (Charge charge : charges) {
            fullAt.put(charge.key(), now + pending(charge.key(), now) + charge.limit().nanosPerCall());
        }
        return Optional.empty();
    }

    /** 다시 다 채워진 키를 지운다. 잠깐 들른 주소의 기록이 쌓이지 않게 한다. */
    @Scheduled(initialDelay = 60_000, fixedDelay = 60_000)
    synchronized void forgetRefilled() {
        long now = nanoTime.getAsLong();
        fullAt.values().removeIf(at -> at - now <= 0);
    }

    synchronized int size() {
        return fullAt.size();
    }

    /** 쓴 양이 다시 채워질 때까지 남은 시간. {@code nanoTime}은 넘칠 수 있어 크기가 아니라 차이로 견준다. */
    private long pending(Key key, long now) {
        Long at = fullAt.get(key);
        return at == null ? 0 : Math.max(0, at - now);
    }
}
