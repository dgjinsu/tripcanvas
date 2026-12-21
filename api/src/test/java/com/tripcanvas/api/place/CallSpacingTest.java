package com.tripcanvas.api.place;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Duration;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 서버 전체의 호출 간격(결정 0096). 시계를 손으로 돌린다. */
class CallSpacingTest {

    private static final long SECOND = Duration.ofSeconds(1).toNanos();

    private final AtomicLong now = new AtomicLong(Long.MAX_VALUE - 3 * SECOND);
    private final CallSpacing spacing = new CallSpacing(Duration.ofSeconds(1), Duration.ofSeconds(2), now::get);

    @Test
    @DisplayName("처음 부르면 바로 부르고, 이어 부르면 1초씩 늦은 차례를 받는다. nanoTime이 넘쳐도 같다")
    void spacesCallsOneSecondApart() {
        assertThat(spacing.reserve()).isZero();
        assertThat(spacing.reserve()).isEqualTo(SECOND);
        assertThat(spacing.reserve()).isEqualTo(2 * SECOND);

        now.addAndGet(2 * SECOND + SECOND / 2);
        assertThat(spacing.reserve()).isEqualTo(SECOND / 2);
    }

    @Test
    @DisplayName("기다릴 시간이 최대 대기를 넘으면 차례를 주지 않고, 잡은 차례도 늘리지 않는다")
    void refusesBeyondMaxWait() {
        spacing.reserve();
        spacing.reserve();
        spacing.reserve();

        assertThat(spacing.reserve()).isEqualTo(CallSpacing.REFUSED);
        assertThat(spacing.reserve()).isEqualTo(CallSpacing.REFUSED);

        now.addAndGet(SECOND);
        assertThat(spacing.reserve()).isEqualTo(2 * SECOND);
    }

    @Test
    @DisplayName("한참 쉬었다 부르면 쌓인 차례 없이 바로 부른다")
    void idleTimeDoesNotBank() {
        spacing.reserve();
        now.addAndGet(60 * SECOND);

        assertThat(spacing.reserve()).isZero();
        assertThat(spacing.reserve()).isEqualTo(SECOND);
    }

    @Test
    @DisplayName("간격이 0이면 늘 바로 부른다. 음수 간격은 받지 않는다")
    void zeroInterval() {
        CallSpacing free = new CallSpacing(Duration.ZERO, Duration.ZERO, now::get);
        assertThat(free.reserve()).isZero();
        assertThat(free.reserve()).isZero();

        assertThatThrownBy(() -> new CallSpacing(Duration.ofSeconds(-1), Duration.ZERO, now::get))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
