package com.tripcanvas.api.account;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.net.http.HttpClient;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

/**
 * 탈퇴한 사람의 카카오 앱 연결을 끊는다(결정 0089). 할 일은 {@code kakao_unlink} 테이블에 있다(V11).
 *
 * <p>탈퇴하는 트랜잭션은 {@link #schedule}로 한 줄을 적기만 하고 카카오를 부르지 않는다. 그래서 카카오가 멈춰도 탈퇴는 된다.
 * 커밋한 뒤 {@link #tryNow}로 한 번 끊어 보고, 실패하면 {@link #run}이 {@code retry-interval}마다 다시 한다.
 * 끊은 뒤에만 줄을 지우므로 서버가 중간에 꺼져도 잃지 않는다.
 *
 * <ul>
 *   <li>어드민 키가 없으면 적지 않고 건너뛴다. 탈퇴는 된다.
 *   <li>카카오가 "이 앱에 연결되지 않은 사용자"라고 답하면 이미 끊은 것으로 본다. 그래서 겹쳐 불러도 된다.
 *   <li>어드민 키, 카카오 응답 본문, 카카오 회원번호는 로그에 담지 않는다.
 * </ul>
 */
@Component
class KakaoUnlink {

    static final String UNLINK_PATH = "/v1/user/unlink";

    /** 카카오 오류 코드. 이 앱에 연결되지 않은 사용자다. 이미 끊었다. */
    static final int NOT_REGISTERED_USER = -101;

    /** 한 번 돌 때 해 보는 수. 다 못 하면 다음에 이어 한다. */
    private static final int BATCH = 100;

    private static final Logger log = LoggerFactory.getLogger(KakaoUnlink.class);

    private final KakaoUnlinkProperties properties;
    private final JdbcClient jdbc;
    private final RestClient rest;

    KakaoUnlink(KakaoUnlinkProperties properties, JdbcClient jdbc) {
        this.properties = properties;
        this.jdbc = jdbc;
        HttpClient http = HttpClient.newBuilder().connectTimeout(properties.timeout()).build();
        JdkClientHttpRequestFactory requests = new JdkClientHttpRequestFactory(http);
        requests.setReadTimeout(properties.timeout());
        this.rest = RestClient.builder()
                .requestFactory(requests)
                .baseUrl(properties.baseUrl())
                .defaultHeader(HttpHeaders.AUTHORIZATION, "KakaoAK " + properties.adminKey())
                .defaultHeader(HttpHeaders.ACCEPT, MediaType.APPLICATION_JSON_VALUE)
                .build();
    }

    /**
     * 이 사람의 연결을 끊을 일을 적는다. 탈퇴하는 {@code @Transactional} 안에서 부른다.
     *
     * @return 적었으면 {@code true}. 어드민 키가 없으면 적지 않고 {@code false}다
     */
    boolean schedule(long kakaoAccountId) {
        if (!properties.configured()) {
            log.warn("카카오 어드민 키(KAKAO_ADMIN_KEY)가 없어 탈퇴한 사람의 카카오 연결 끊기를 건너뛰었다.");
            return false;
        }
        jdbc.sql("""
                        insert into kakao_unlink (kakao_account_id) values (?)
                        on conflict (kakao_account_id) do update
                           set requested_at = now(),
                               run_after = now()
                        """)
                .param(kakaoAccountId)
                .update();
        return true;
    }

    /** 적어 둔 일을 바로 한 번 해 본다. 커밋한 뒤 트랜잭션 밖에서 부른다. 실패해도 던지지 않는다. */
    void tryNow(long kakaoAccountId) {
        attempt(kakaoAccountId);
    }

    /** 때가 된 일을 다시 한다. 실패한 줄은 뒤로 미루므로 이번에 다시 고르지 않는다. */
    @Scheduled(initialDelayString = "${tripcanvas.kakao.unlink.retry-interval}",
            fixedDelayString = "${tripcanvas.kakao.unlink.retry-interval}")
    void run() {
        if (!properties.configured()) {
            return;
        }
        List<Long> due = jdbc.sql("""
                        select kakao_account_id
                          from kakao_unlink
                         where run_after <= now()
                         order by run_after, kakao_account_id
                         limit :batch
                        """)
                .param("batch", BATCH)
                .query(Long.class)
                .list();
        for (long kakaoAccountId : due) {
            attempt(kakaoAccountId);
        }
    }

    private void attempt(long kakaoAccountId) {
        if (!properties.configured()) {
            return;
        }
        String failure = unlink(kakaoAccountId);
        if (failure == null) {
            jdbc.sql("delete from kakao_unlink where kakao_account_id = ?").param(kakaoAccountId).update();
            log.info("탈퇴한 사람의 카카오 연결을 끊었다.");
            return;
        }
        jdbc.sql("""
                        update kakao_unlink
                           set attempts = attempts + 1,
                               run_after = now() + :interval * interval '1 millisecond'
                         where kakao_account_id = :id
                        """)
                .param("interval", properties.retryInterval().toMillis())
                .param("id", kakaoAccountId)
                .update();
        log.warn("탈퇴한 사람의 카카오 연결을 끊지 못했다. 나중에 다시 한다 ({})", failure);
    }

    /**
     * 카카오에 연결 끊기를 요청한다.
     *
     * @return 끊었거나 이미 끊겨 있으면 {@code null}. 실패하면 로그에 남길 짧은 이유(상태 코드나 예외 종류)
     */
    private String unlink(long kakaoAccountId) {
        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add("target_id_type", "user_id");
        form.add("target_id", Long.toString(kakaoAccountId));
        try {
            rest.post().uri(UNLINK_PATH)
                    .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                    .body(form)
                    .retrieve()
                    .toBodilessEntity();
            return null;
        } catch (RestClientResponseException e) {
            // 메시지에 응답 본문이 들어 있어 로그에 담지 않는다. 상태 코드와 카카오 오류 코드만 본다.
            Integer code = errorCode(e);
            if (code != null && code == NOT_REGISTERED_USER) {
                return null;
            }
            return "상태 " + e.getStatusCode().value() + (code == null ? "" : ", 코드 " + code);
        } catch (RestClientException e) {
            return e.getClass().getSimpleName();
        }
    }

    private static Integer errorCode(RestClientResponseException e) {
        try {
            KakaoError error = e.getResponseBodyAs(KakaoError.class);
            return error == null ? null : error.code();
        } catch (RuntimeException unreadable) {
            return null;
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record KakaoError(Integer code) {
    }
}
