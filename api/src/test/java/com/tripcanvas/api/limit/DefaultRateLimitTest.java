package com.tripcanvas.api.limit;

import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.limit.RateLimitProperties.Limit;
import com.tripcanvas.api.limit.RateLimitProperties.Rules;
import com.tripcanvas.api.limit.RateLimiter.Charge;
import com.tripcanvas.api.limit.RateLimiter.Key;
import com.tripcanvas.api.limit.RateLimiter.Scope;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.env.YamlPropertySourceLoader;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.io.ClassPathResource;

/** {@code application.yml}의 기본값이 정상 사용은 받고 카카오 하루 한도는 지키는지 본다(결정 0045의 계산). */
class DefaultRateLimitTest {

    /** 제품의 상한(docs/product.md). */
    private static final int PINS = 300;
    /** 체인점처럼 좌표로만 찾아지는 핀 하나를 찾는 호출(결정 0040). */
    private static final int MAX_CALLS_PER_PIN = 4;
    private static final int KAKAO_DAILY_QUOTA = 100_000;
    private static final int MAX_PARTICIPANTS = 6;

    /** 시계를 멈춘다. 부르는 동안 다시 차는 것 없이도 견뎌야 한다. */
    private final RateLimiter limiter = new RateLimiter(() -> 0);
    private Rules places;

    @BeforeEach
    void readDefaults() throws Exception {
        StandardEnvironment environment = new StandardEnvironment();
        new YamlPropertySourceLoader().load("application.yml", new ClassPathResource("application.yml"))
                .forEach(environment.getPropertySources()::addLast);
        places = Binder.get(environment).bind("tripcanvas.rate-limit", RateLimitProperties.class).get().places();
    }

    @Test
    @DisplayName("핀 300개가 모두 4번씩 드는 여행을 열고 다섯 번 새로 고쳐도 막히지 않는다")
    void reloadsLargestTrip() {
        assertThat(openTrip("a", "home", 6)).isZero();
    }

    @Test
    @DisplayName("한 주소에서 10명이 그런 여행을 두 번씩 열어도 막히지 않는다")
    void sharedAddress() {
        for (int i = 0; i < 10; i++) {
            assertThat(openTrip("person" + i, "cafe", 2)).isZero();
        }
    }

    @Test
    @DisplayName("여행 하나의 여섯 명이나 한 주소가 하루 종일 불러도 카카오 하루 한도를 다 쓰지 못한다")
    void staysUnderKakaoQuota() {
        assertThat(perDay(places.person()) * MAX_PARTICIPANTS).isLessThan(KAKAO_DAILY_QUOTA);
        assertThat(perDay(places.address())).isLessThan(KAKAO_DAILY_QUOTA / 2);
    }

    /** 막힌 횟수를 돌려준다. */
    private int openTrip(String person, String address, int times) {
        List<Charge> charges = List.of(
                new Charge(new Key(RateLimitGroup.PLACES, Scope.PERSON, person), places.person()),
                new Charge(new Key(RateLimitGroup.PLACES, Scope.ADDRESS, address), places.address()));
        int blocked = 0;
        for (int i = 0; i < PINS * MAX_CALLS_PER_PIN * times; i++) {
            blocked += limiter.spend(charges).isPresent() ? 1 : 0;
        }
        return blocked;
    }

    private static int perDay(Limit limit) {
        return limit.capacity() + limit.refillPerMinute() * 24 * 60;
    }
}
