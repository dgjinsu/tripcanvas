package com.tripcanvas.api.auth;

import static org.springframework.security.web.servlet.util.matcher.PathPatternRequestMatcher.pathPattern;

import com.tripcanvas.api.participant.ParticipantRepository;
import javax.crypto.SecretKey;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configurers.AbstractHttpConfigurer;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.logout.HttpStatusReturningLogoutSuccessHandler;
import org.springframework.security.web.csrf.CsrfFilter;
import org.springframework.security.web.util.matcher.OrRequestMatcher;
import org.springframework.security.web.util.matcher.RequestMatcher;

/**
 * 인증은 두 가지다(결정 0014).
 *
 * <ul>
 *   <li><b>참여자 토큰</b>: {@code Authorization: Bearer}로 받는 JWT. 아래 {@link #PARTICIPANT_REQUESTS}만 이것으로 부른다.
 *       세션을 보지 않고 CSRF도 검사하지 않는다.
 *   <li><b>세션</b>: 카카오로 로그인한 만든 사람의 쿠키. 나머지 요청은 모두 이쪽이다.
 *       {@code POST}는 {@code XSRF-TOKEN} 쿠키 값을 {@code X-XSRF-TOKEN} 헤더로 보내야 한다.
 *       {@code /api/invites/**}와 여행 기록 보기 {@code /api/recaps/**}(결정 0082), 웹 푸시 공개 키 {@code GET /api/push/key}(결정 0092)는
 *       로그인과 CSRF 없이 부른다.
 * </ul>
 *
 * <p>요청 경로로 체인을 고른다. 헤더로 고르지 않으므로 세션 요청에 토큰이 붙어도, 토큰 요청에 쿠키가 붙어도 섞이지 않는다.
 */
@Configuration(proxyBeanMethods = false)
class SecurityConfig {

    /** 참여자 토큰으로 부르는 요청. 토큰 요청이 늘면 여기에 더한다. */
    static final RequestMatcher PARTICIPANT_REQUESTS = new OrRequestMatcher(
            pathPattern(HttpMethod.GET, "/api/trips/{id}"),
            pathPattern(HttpMethod.PUT, "/api/trips/{id}"),
            pathPattern(HttpMethod.GET, "/api/trips/{id}/participants"),
            pathPattern(HttpMethod.GET, "/api/places/search"),
            pathPattern(HttpMethod.GET, "/api/places/address"),
            pathPattern(HttpMethod.GET, "/api/places/nearest-station"),
            pathPattern(HttpMethod.GET, "/api/places/travel-time"),
            pathPattern(HttpMethod.GET, "/api/places/world/search"),
            pathPattern(HttpMethod.GET, "/api/places/world/korean-search"),
            pathPattern(HttpMethod.GET, "/api/places/world/address"),
            pathPattern(HttpMethod.GET, "/api/places/world/details"),
            pathPattern(HttpMethod.GET, "/api/places/world/nearest-station"),
            pathPattern(HttpMethod.GET, "/api/exchange-rates/{currency}"),
            pathPattern(HttpMethod.POST, "/api/trips/{id}/candidates/preview"),
            pathPattern(HttpMethod.POST, "/api/trips/{id}/photos"),
            pathPattern(HttpMethod.GET, "/api/trips/{id}/photos/{photoId}"),
            pathPattern(HttpMethod.PUT, "/api/trips/{id}/push-subscription"),
            pathPattern(HttpMethod.POST, "/api/trips/{id}/comment-notifications"));

    /**
     * 여행에서 나가기(결정 0085). 참여자 토큰으로 부르지만 이미 나간 사람의 토큰도 받는다.
     * 그래서 위 묶음과 확인기가 다른 체인을 따로 둔다.
     */
    static final RequestMatcher LEAVE_REQUEST = pathPattern(HttpMethod.POST, "/api/trips/{id}/leave");

    static final String KAKAO_LOGIN_START = "/oauth2/authorization/kakao";

    /** 여행에서 나가기. 확인기만 다르고 나머지는 참여자 토큰 체인과 같다 */
    @Bean
    @Order(0)
    SecurityFilterChain leaveChain(HttpSecurity http, SecretKey participantTokenKey,
            ParticipantRepository participants, ProblemSupport problems) throws Exception {
        return tokenChain(http.securityMatcher(LEAVE_REQUEST),
                ParticipantTokenConfig.leaveTokenDecoder(participantTokenKey, participants), problems);
    }

    @Bean
    @Order(1)
    SecurityFilterChain participantTokenChain(HttpSecurity http, JwtDecoder participantTokenDecoder,
            ProblemSupport problems) throws Exception {
        return tokenChain(http.securityMatcher(PARTICIPANT_REQUESTS), participantTokenDecoder, problems);
    }

    private static SecurityFilterChain tokenChain(HttpSecurity http, JwtDecoder decoder, ProblemSupport problems)
            throws Exception {
        http.authorizeHttpRequests(requests -> requests.anyRequest().authenticated())
                .oauth2ResourceServer(server -> server
                        .jwt(jwt -> jwt.decoder(decoder))
                        .authenticationEntryPoint(problems)
                        .accessDeniedHandler(problems))
                // 세션을 만들지도 읽지도 않는다. 쿠키만 있는 요청은 401이다.
                // STATELESS를 주면 SessionManagementFilter가 붙고, 그 기본 세션 고정 보호가 토큰 인증마다 세션 ID를 바꾼다.
                // 브라우저는 토큰 요청에도 만든 사람의 세션 쿠키를 실으므로, 그대로 두면 동시에 나간 세션 요청이 401이 된다.
                // 그래서 이 체인에서만 끈다. 세션 체인의 로그인 때 세션 고정 보호는 그대로다.
                .sessionManagement(session -> session
                        .sessionCreationPolicy(SessionCreationPolicy.STATELESS)
                        .sessionFixation(fixation -> fixation.none()))
                // 토큰은 브라우저가 저절로 붙이지 않으므로 CSRF 검사가 필요 없다.
                .csrf(AbstractHttpConfigurer::disable)
                .requestCache(AbstractHttpConfigurer::disable)
                .exceptionHandling(exceptions -> exceptions
                        .authenticationEntryPoint(problems)
                        .accessDeniedHandler(problems));
        return http.build();
    }

    @Bean
    @Order(2)
    SecurityFilterChain sessionChain(HttpSecurity http, ProblemSupport problems) throws Exception {
        http.authorizeHttpRequests(requests -> requests
                        .requestMatchers("/api/invites/**").permitAll()
                        // 링크를 가진 누구나 보는 여행 기록(결정 0082). GET만 있다.
                        .requestMatchers(HttpMethod.GET, "/api/recaps/**").permitAll()
                        // 웹 푸시의 VAPID 공개 키(결정 0092). 비밀이 아니다. 화면이 기기를 구독할 때 쓴다.
                        .requestMatchers(HttpMethod.GET, "/api/push/key").permitAll()
                        .requestMatchers("/actuator/health", "/actuator/health/**").permitAll()
                        // 운영에서는 관리 포트(8081)로 떼고 Nginx가 넘기지 않는다. Prometheus가 내부망에서만 긁는다(결정 0030).
                        .requestMatchers("/actuator/prometheus").permitAll()
                        .requestMatchers("/error").permitAll()
                        .anyRequest().authenticated())
                // 화면이 /oauth2/authorization/kakao로 이동해 로그인을 시작한다.
                // 카카오가 돌려보내는 주소는 {baseUrl}/login/oauth2/code/kakao다(application.yml).
                .oauth2Login(login -> login
                        .loginPage(KAKAO_LOGIN_START)
                        .defaultSuccessUrl("/", true)
                        .failureUrl("/?login=failed"))
                .logout(logout -> logout
                        .logoutUrl("/api/logout")
                        .logoutSuccessHandler(new HttpStatusReturningLogoutSuccessHandler(HttpStatus.NO_CONTENT))
                        .deleteCookies("JSESSIONID"))
                // XSRF-TOKEN 쿠키(스크립트가 읽는다) + X-XSRF-TOKEN 헤더.
                .csrf(csrf -> csrf
                        .spa()
                        .ignoringRequestMatchers("/api/invites/**"))
                .addFilterAfter(new CsrfCookieFilter(), CsrfFilter.class)
                // 로그인 전 요청을 세션에 저장하지 않는다. 로그인 뒤에는 늘 /로 간다.
                .requestCache(AbstractHttpConfigurer::disable)
                .exceptionHandling(exceptions -> exceptions
                        .authenticationEntryPoint(problems)
                        .accessDeniedHandler(problems));
        return http.build();
    }
}
