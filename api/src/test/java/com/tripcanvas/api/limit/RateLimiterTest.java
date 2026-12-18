package com.tripcanvas.api.limit;

import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.limit.RateLimitProperties.Limit;
import com.tripcanvas.api.limit.RateLimiter.Charge;
import com.tripcanvas.api.limit.RateLimiter.Key;
import com.tripcanvas.api.limit.RateLimiter.Rejection;
import com.tripcanvas.api.limit.RateLimiter.Scope;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.Callable;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** 시계를 손으로 돌려 세는 법을 본다. */
class RateLimiterTest {

    /** {@code System.nanoTime()}은 넘칠 수 있다. 테스트하는 동안 넘치는 자리에서 시작한다. */
    private final AtomicLong clock = new AtomicLong(Long.MAX_VALUE - Duration.ofSeconds(5).toNanos());
    private final RateLimiter limiter = new RateLimiter(clock::get);

    /** 한꺼번에 3번, 10초에 한 번씩 풀린다. */
    private final Limit three = Limit.perMinute(3, 6);

    @Test
    @DisplayName("capacity번까지 받고 그다음은 막는다. 기다릴 시간을 초로 올려 알려 준다")
    void blocksAfterCapacity() {
        assertThat(allowed(person("a"), 3)).isEqualTo(3);

        assertThat(limiter.spend(List.of(person("a")))).contains(new Rejection(Scope.PERSON, 10));

        pass(Duration.ofMillis(3_500));
        assertThat(limiter.spend(List.of(person("a")))).contains(new Rejection(Scope.PERSON, 7));
    }

    @Test
    @DisplayName("알려 준 시간이 지나면 한 번, 다 채워지면 다시 capacity번 받는다")
    void refills() {
        allowed(person("a"), 3);

        pass(Duration.ofSeconds(10).minusNanos(1));
        assertThat(allowed(person("a"), 2)).isZero();
        pass(Duration.ofNanos(1));
        assertThat(allowed(person("a"), 2)).isEqualTo(1);

        pass(Duration.ofHours(1));
        assertThat(allowed(person("a"), 10)).isEqualTo(3);
    }

    @Test
    @DisplayName("막힌 호출은 세지 않는다. 계속 두드려도 풀리는 때가 늦어지지 않는다")
    void rejectedCallsAreFree() {
        allowed(person("a"), 3);
        assertThat(allowed(person("a"), 1_000)).isZero();

        pass(Duration.ofSeconds(10));

        assertThat(allowed(person("a"), 1)).isEqualTo(1);
    }

    @Test
    @DisplayName("사람마다, 묶음마다 따로 센다")
    void countsSeparately() {
        allowed(person("a"), 3);

        assertThat(allowed(person("b"), 5)).isEqualTo(3);
        assertThat(allowed(new Charge(new Key(RateLimitGroup.PREVIEW, Scope.PERSON, "a"), three), 5)).isEqualTo(3);
        assertThat(allowed(address("a"), 5)).isEqualTo(3);
    }

    @Test
    @DisplayName("사람과 주소를 함께 셀 때 한쪽이 막으면 다른 쪽도 쓰지 않는다")
    void spendsAllOrNothing() {
        allowed(person("a"), 3);

        // a가 막힌 채로 두드려도 같은 주소의 자리는 줄지 않는다.
        for (int i = 0; i < 100; i++) {
            assertThat(limiter.spend(List.of(person("a"), address("home"))))
                    .map(Rejection::scope).contains(Scope.PERSON);
        }
        assertThat(limiter.spend(List.of(person("b"), address("home")))).isEmpty();
        assertThat(allowed(address("home"), 5)).isEqualTo(2);

        // 이번에는 주소가 막는다. b의 자리는 2번 그대로 남는다.
        assertThat(limiter.spend(List.of(person("b"), address("home")))).map(Rejection::scope).contains(Scope.ADDRESS);
        assertThat(allowed(person("b"), 5)).isEqualTo(2);
    }

    @Test
    @DisplayName("둘 다 막으면 더 오래 기다려야 하는 쪽을 알려 준다")
    void reportsLongerWait() {
        Charge slow = new Charge(new Key(RateLimitGroup.PLACES, Scope.ADDRESS, "home"), Limit.perMinute(1, 1));
        allowed(person("a"), 3);
        allowed(slow, 1);

        assertThat(limiter.spend(List.of(person("a"), slow))).contains(new Rejection(Scope.ADDRESS, 60));
        assertThat(limiter.spend(List.of(slow, person("a")))).contains(new Rejection(Scope.ADDRESS, 60));
    }

    @Test
    @DisplayName("여러 스레드가 동시에 불러도 정확히 capacity번만 받는다")
    void countsConcurrentCalls() throws Exception {
        Charge shared = new Charge(new Key(RateLimitGroup.PLACES, Scope.PERSON, "a"), Limit.perMinute(500, 1));
        int threads = 16;
        CountDownLatch start = new CountDownLatch(1);
        List<Future<Integer>> results = new ArrayList<>();
        try (ExecutorService pool = Executors.newFixedThreadPool(threads)) {
            Callable<Integer> calls = () -> {
                start.await();
                return allowed(shared, 200);
            };
            for (int i = 0; i < threads; i++) {
                results.add(pool.submit(calls));
            }
            start.countDown();
            int total = 0;
            for (Future<Integer> result : results) {
                total += result.get();
            }
            assertThat(total).isEqualTo(500);
        }
    }

    @Test
    @DisplayName("다 채워진 기록만 지운다. 지워도 남은 양은 바뀌지 않는다")
    void forgetsRefilled() {
        for (int i = 0; i < 1_000; i++) {
            allowed(address("198.51.100." + i), 1);
        }
        allowed(person("a"), 3);
        assertThat(limiter.size()).isEqualTo(1_001);

        pass(Duration.ofSeconds(10));
        limiter.forgetRefilled();

        assertThat(limiter.size()).isEqualTo(1);
        assertThat(allowed(person("a"), 5)).isEqualTo(1);

        pass(Duration.ofSeconds(30));
        limiter.forgetRefilled();
        assertThat(limiter.size()).isZero();
    }

    private Charge person(String who) {
        return new Charge(new Key(RateLimitGroup.PLACES, Scope.PERSON, who), three);
    }

    private Charge address(String who) {
        return new Charge(new Key(RateLimitGroup.PLACES, Scope.ADDRESS, who), three);
    }

    /** {@code calls}번 불러서 받아 준 횟수. */
    private int allowed(Charge charge, int calls) {
        int allowed = 0;
        for (int i = 0; i < calls; i++) {
            Optional<Rejection> rejection = limiter.spend(List.of(charge));
            if (rejection.isEmpty()) {
                allowed++;
            }
        }
        return allowed;
    }

    private void pass(Duration duration) {
        clock.addAndGet(duration.toNanos());
    }
}
