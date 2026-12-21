package com.tripcanvas.api.place;

import java.time.Duration;
import java.util.function.LongSupplier;

/**
 * 서버 전체에서 바깥 서버를 부르는 간격을 지킨다(결정 0096). 사람이나 주소와 상관없이 하나로 센다.
 *
 * <p>부를 차례를 하나씩 나눠 준다. 차례와 차례 사이는 {@code interval}이다. 차례가 {@code maxWait}보다 늦으면
 * 차례를 주지 않는다. 그래서 기다리는 요청이 쌓이지 않는다.
 *
 * <p>메모리에만 센다. API 서버가 하나라서 서버 전체와 같다.
 */
final class CallSpacing {

    /** 차례를 받지 못했다. */
    static final long REFUSED = -1;

    private final long intervalNanos;
    private final long maxWaitNanos;
    private final LongSupplier nanoTime;
    /** 다음 차례가 비는 때({@link System#nanoTime()} 기준). 아직 부른 적이 없으면 비어 있다. */
    private Long next;

    CallSpacing(Duration interval, Duration maxWait, LongSupplier nanoTime) {
        if (interval.isNegative() || maxWait.isNegative()) {
            throw new IllegalArgumentException("interval과 maxWait은 0 이상이다.");
        }
        this.intervalNanos = interval.toNanos();
        this.maxWaitNanos = maxWait.toNanos();
        this.nanoTime = nanoTime;
    }

    /**
     * 다음 차례를 받는다. 돌려준 시간(나노초)만큼 기다린 뒤 부른다. 0이면 바로 부른다.
     * 기다릴 시간이 {@code maxWait}을 넘으면 차례를 잡지 않고 {@link #REFUSED}다.
     */
    synchronized long reserve() {
        long now = nanoTime.getAsLong();
        // nanoTime은 넘칠 수 있어 크기가 아니라 차이로 비교한다.
        long wait = next == null || next - now <= 0 ? 0 : next - now;
        if (wait > maxWaitNanos) {
            return REFUSED;
        }
        next = now + wait + intervalNanos;
        return wait;
    }
}
