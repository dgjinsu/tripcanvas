package com.tripcanvas.api.limit;

import com.tripcanvas.api.error.TooManyRequestsException;
import com.tripcanvas.api.limit.RateLimitProperties.Rules;
import com.tripcanvas.api.limit.RateLimiter.Charge;
import com.tripcanvas.api.limit.RateLimiter.Key;
import com.tripcanvas.api.limit.RateLimiter.Rejection;
import com.tripcanvas.api.limit.RateLimiter.Scope;
import io.micrometer.core.instrument.Counter;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.security.Principal;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import org.springframework.core.annotation.AnnotatedElementUtils;
import org.springframework.stereotype.Component;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;

/**
 * {@link RateLimited}가 붙은 메서드를 부르기 전에 센다(결정 0045). 넘으면 429 {@code TOO_MANY_REQUESTS}다.
 *
 * <p>인증을 마친 뒤이고 본문을 읽기 전이다. 토큰이 틀린 요청은 여기 오기 전에 401로 끝나 세지 않는다.
 */
@Component
class RateLimitInterceptor implements HandlerInterceptor {

    /** 막은 횟수. {@code limit}은 묶음, {@code scope}는 사람({@code person})이나 주소({@code address})다. */
    static final String REJECTED_METRIC = "tripcanvas.rate.limit.rejected";

    private final RateLimiter limiter;
    private final RateLimitProperties properties;
    private final MeterRegistry registry;

    RateLimitInterceptor(RateLimiter limiter, RateLimitProperties properties, MeterRegistry registry) {
        this.limiter = limiter;
        this.properties = properties;
        this.registry = registry;
        // 처음 막기 전에도 0으로 보이게 한다. 없다가 생긴 지표는 Prometheus가 첫 증가를 세지 못한다.
        for (RateLimitGroup group : RateLimitGroup.values()) {
            Rules rules = properties.of(group);
            if (rules.person() != null) {
                rejected(group, Scope.PERSON);
            }
            if (rules.address() != null) {
                rejected(group, Scope.ADDRESS);
            }
        }
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
        if (!(handler instanceof HandlerMethod method)) {
            return true;
        }
        RateLimited limited = method.getMethodAnnotation(RateLimited.class);
        if (limited == null) {
            limited = AnnotatedElementUtils.findMergedAnnotation(method.getBeanType(), RateLimited.class);
        }
        if (limited == null) {
            return true;
        }
        RateLimitGroup group = limited.value();
        Optional<Rejection> rejection = limiter.spend(charges(group, request));
        if (rejection.isPresent()) {
            rejected(group, rejection.get().scope()).increment();
            throw new TooManyRequestsException(rejection.get().retryAfterSeconds());
        }
        return true;
    }

    private List<Charge> charges(RateLimitGroup group, HttpServletRequest request) {
        Rules rules = properties.of(group);
        List<Charge> charges = new ArrayList<>(2);
        // 참여자 토큰이면 참여자 id다. 같은 사람이 토큰을 다시 받아도 이어서 센다.
        Principal principal = request.getUserPrincipal();
        if (rules.person() != null && principal != null) {
            charges.add(new Charge(new Key(group, Scope.PERSON, principal.getName()), rules.person()));
        }
        if (rules.address() != null) {
            // 운영에서는 Nginx가 X-Forwarded-For에 넣은 주소다(application.yml의 server.request.header.forwarded).
            String address = ClientAddresses.unit(request.getRemoteAddr());
            charges.add(new Charge(new Key(group, Scope.ADDRESS, address), rules.address()));
        }
        return charges;
    }

    private Counter rejected(RateLimitGroup group, Scope scope) {
        return Counter.builder(REJECTED_METRIC)
                .description("호출 제한으로 막은 요청 수")
                .tag("limit", group.label())
                .tag("scope", scope.label())
                .register(registry);
    }
}
