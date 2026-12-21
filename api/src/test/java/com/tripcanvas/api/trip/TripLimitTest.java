package com.tripcanvas.api.trip;

import static com.tripcanvas.api.TestSupport.kakaoLogin;
import static com.tripcanvas.api.TestSupport.newKakaoId;
import static com.tripcanvas.api.TestSupport.readUuid;
import static com.tripcanvas.api.TestSupport.xsrf;
import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.ApiIntegrationTest;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** 한 사람이 가진 여행 수의 상한(결정 0053). 테스트에서는 {@link ApiIntegrationTest#TRIPS_PER_OWNER}개다. */
@ApiIntegrationTest
class TripLimitTest {

    private static final int LIMIT = ApiIntegrationTest.TRIPS_PER_OWNER;

    @Autowired
    MockMvcTester mvc;

    @Autowired
    JdbcClient jdbc;

    @Test
    @DisplayName("상한까지 만들면 409 TRIP_LIMIT_EXCEEDED이고, 하나를 지우면 다시 만들 수 있다")
    void limitAndDelete() {
        long me = newKakaoId();
        UUID first = readUuid(create(me), "$.trip.id");
        for (int i = 1; i < LIMIT; i++) {
            assertThat(create(me)).hasStatus(HttpStatus.CREATED);
        }

        assertThat(create(me)).hasStatus(HttpStatus.CONFLICT)
                .hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .bodyJson().extractingPath("$.code").isEqualTo("TRIP_LIMIT_EXCEEDED");
        assertThat(owned(me)).isEqualTo(LIMIT);
        // 다른 사람은 그대로 만든다.
        assertThat(create(newKakaoId())).hasStatus(HttpStatus.CREATED);

        assertThat(mvc.delete().uri("/api/trips/{id}", first).with(kakaoLogin(me, "진수")).with(xsrf()).exchange())
                .hasStatus(HttpStatus.NO_CONTENT);
        assertThat(create(me)).hasStatus(HttpStatus.CREATED);
        assertThat(create(me)).hasStatus(HttpStatus.CONFLICT);
    }

    @Test
    @DisplayName("한 사람이 동시에 만들어도 상한을 넘지 않는다")
    void holdsUnderConcurrency() throws Exception {
        long me = newKakaoId();
        int calls = LIMIT * 2;
        CyclicBarrier start = new CyclicBarrier(calls);
        ExecutorService pool = Executors.newFixedThreadPool(calls);
        try {
            List<Future<Integer>> results = new ArrayList<>();
            for (int i = 0; i < calls; i++) {
                Callable<Integer> call = () -> {
                    start.await();
                    return create(me).getResponse().getStatus();
                };
                results.add(pool.submit(call));
            }
            List<Integer> statuses = new ArrayList<>();
            for (Future<Integer> result : results) {
                statuses.add(result.get());
            }
            assertThat(statuses).containsOnly(201, 409);
            assertThat(statuses).filteredOn(status -> status == 201).hasSize(LIMIT);
            assertThat(owned(me)).isEqualTo(LIMIT);
        } finally {
            pool.shutdownNow();
        }
    }

    private MvcTestResult create(long kakaoId) {
        return mvc.post().uri("/api/trips")
                .with(kakaoLogin(kakaoId, "진수"))
                .with(xsrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"title": "상한", "startDate": "2027-03-14", "endDate": "2027-03-16", "region": "부산"}
                        """)
                .exchange();
    }

    private int owned(long kakaoId) {
        return jdbc.sql("""
                        select count(*) from trip t join participant p on p.id = t.created_by
                         where p.kakao_account_id = ?
                        """).param(kakaoId).query(Integer.class).single();
    }
}
