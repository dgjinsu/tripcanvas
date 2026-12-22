package com.tripcanvas.api.trip;

import static com.tripcanvas.api.TestSupport.body;
import static com.tripcanvas.api.TestSupport.kakaoLogin;
import static com.tripcanvas.api.TestSupport.newKakaoId;
import static com.tripcanvas.api.TestSupport.read;
import static com.tripcanvas.api.TestSupport.readUuid;
import static com.tripcanvas.api.TestSupport.verifiedClaims;
import static com.tripcanvas.api.TestSupport.xsrf;
import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.participant.RealtimeAccessNotifier;
import java.sql.Connection;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import javax.sql.DataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.postgresql.PGConnection;
import org.postgresql.PGNotification;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** 참여자가 스스로 여행에서 나가기(결정 0085). 참여자 토큰으로 부른다. */
@ApiIntegrationTest
class LeaveTripApiTest {

    @Autowired
    MockMvcTester mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    DataSource dataSource;

    long owner;
    UUID tripId;
    UUID ownerId;
    String ownerToken;
    String editCode;
    String viewCode;
    UUID minji;
    String minjiToken;

    @BeforeEach
    void createTrip() {
        owner = newKakaoId();
        MvcTestResult created = mvc.post().uri("/api/trips")
                .with(kakaoLogin(owner, "진수"))
                .with(xsrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"title": "부산 2박 3일", "startDate": "2027-03-14", "endDate": "2027-03-16", "region": "부산"}
                        """)
                .exchange();
        assertThat(created).hasStatus(HttpStatus.CREATED);
        tripId = readUuid(created, "$.trip.id");
        ownerToken = read(created, "$.participantToken");
        ownerId = UUID.fromString(verifiedClaims(ownerToken).getSubject());

        MvcTestResult codes = mvc.get().uri("/api/trips/{id}/invites", tripId).with(kakaoLogin(owner, "진수")).exchange();
        editCode = read(codes, "$.edit");
        viewCode = read(codes, "$.view");

        MvcTestResult joined = join(editCode, "{\"nickname\": \"민지\", \"color\": \"#DB2777\"}");
        assertThat(joined).hasStatusOk();
        minji = readUuid(joined, "$.participantId");
        minjiToken = read(joined, "$.participantToken");
    }

    @Test
    @DisplayName("POST /api/trips/{id}/leave: 나가면 내보낸 것과 같다. 토큰이 401, 참여자 목록에 removed로 남고, 이름으로 다시 들어오지 못한다")
    void leave() {
        assertThat(getTrip(minjiToken)).hasStatusOk();

        assertThat(leave(minjiToken)).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(getTrip(minjiToken)).hasStatus(HttpStatus.UNAUTHORIZED)
                .bodyJson().extractingPath("$.code").isEqualTo("UNAUTHORIZED");
        assertThat(mvc.get().uri("/api/trips/{id}/participants", tripId).header("Authorization", "Bearer " + ownerToken))
                .hasStatusOk().bodyJson().isStrictlyEqualTo("""
                        [{"id": "%s", "nickname": "진수", "color": "#2563EB", "owner": true, "removed": false, "role": "EDIT"},
                         {"id": "%s", "nickname": "민지", "color": "#DB2777", "owner": false, "removed": true, "role": "EDIT"}]
                        """.formatted(ownerId, minji));
        assertThat(JsonPath.<List<String>>read(body(mvc.get().uri("/api/invites/{code}", editCode).exchange()),
                "$.participants[*].nickname")).containsExactly("진수");
        assertThat(join(editCode, "{\"participantId\": \"%s\"}".formatted(minji)))
                .hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    @DisplayName("나간 사람은 같은 링크로 처음 고른 색을 다시 골라 들어온다. 6명이 찼어도 한 사람이 나가면 새 사람을 받는다(결정 0091)")
    void leaveFreesColor() {
        String[] colors = {"#047857", "#B45309", "#7048E8", "#0E7490"};
        for (int i = 0; i < colors.length; i++) {
            assertThat(join(editCode, "{\"nickname\": \"친구%d\", \"color\": \"%s\"}".formatted(i, colors[i])))
                    .hasStatusOk();
        }
        assertThat(join(editCode, "{\"nickname\": \"새 사람\", \"color\": \"#DB2777\"}"))
                .hasStatus(HttpStatus.CONFLICT).bodyJson().extractingPath("$.code").isEqualTo("NO_COLOR_LEFT");

        assertThat(leave(minjiToken)).hasStatus(HttpStatus.NO_CONTENT);

        MvcTestResult again = join(editCode, "{\"nickname\": \"민지\", \"color\": \"#DB2777\"}");
        assertThat(again).hasStatusOk();
        assertThat(readUuid(again, "$.participantId")).isNotEqualTo(minji);
        // 나간 행은 남아 이름을 찾는 데 쓴다. 새 행과 색이 같다.
        assertThat(jdbc.queryForList("select removed_at is not null as gone from participant"
                + " where trip_id = ? and color = '#DB2777' order by id", Boolean.class, tripId))
                .containsExactly(true, false);
    }

    @Test
    @DisplayName("이미 나간 토큰으로 다시 불러도 204다. 나간 시각은 처음 그대로다")
    void leaveTwice() {
        assertThat(leave(minjiToken)).hasStatus(HttpStatus.NO_CONTENT);
        Object first = jdbc.queryForObject("select removed_at from participant where id = ?", Object.class, minji);

        assertThat(leave(minjiToken)).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(jdbc.queryForObject("select removed_at from participant where id = ?", Object.class, minji))
                .isEqualTo(first);
    }

    @Test
    @DisplayName("만든 사람이 내보낸 뒤에 나가기를 불러도 204다")
    void leaveAfterRemoved() {
        assertThat(mvc.delete().uri("/api/trips/{id}/participants/{pid}", tripId, minji)
                .with(kakaoLogin(owner, "진수")).with(xsrf())).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(leave(minjiToken)).hasStatus(HttpStatus.NO_CONTENT);
    }

    @Test
    @DisplayName("보기 권한으로 들어온 사람도 나갈 수 있다")
    void viewerLeaves() {
        MvcTestResult joined = join(viewCode, "{\"nickname\": \"하늘\", \"color\": \"#047857\"}");
        assertThat(joined).hasStatusOk();
        String token = read(joined, "$.participantToken");

        assertThat(leave(token)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(getTrip(token)).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    @DisplayName("만든 사람은 나갈 수 없다(403). 토큰은 그대로 쓴다")
    void ownerCannotLeave() {
        assertThat(leave(ownerToken)).hasStatus(HttpStatus.FORBIDDEN)
                .bodyJson().extractingPath("$.code").isEqualTo("FORBIDDEN");
        assertThat(getTrip(ownerToken)).hasStatusOk();
    }

    @Test
    @DisplayName("토큰이 없거나 세션만 있으면 401, 다른 여행의 토큰이면 403이다. 아무도 나가지 않는다")
    void rejectsWrongCaller() {
        assertThat(mvc.post().uri("/api/trips/{id}/leave", tripId).exchange())
                .hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.post().uri("/api/trips/{id}/leave", tripId).with(kakaoLogin(owner, "진수")).with(xsrf())
                .exchange()).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.post().uri("/api/trips/{id}/leave", UUID.randomUUID())
                .header("Authorization", "Bearer " + minjiToken).exchange())
                .hasStatus(HttpStatus.FORBIDDEN);
        assertThat(mvc.post().uri("/api/trips/{id}/leave", tripId)
                .header("Authorization", "Bearer not-a-token").exchange())
                .hasStatus(HttpStatus.UNAUTHORIZED);

        assertThat(getTrip(minjiToken)).hasStatusOk();
    }

    @Test
    @DisplayName("지운 여행의 토큰은 401이다")
    void deletedTrip() {
        assertThat(mvc.delete().uri("/api/trips/{id}", tripId).with(kakaoLogin(owner, "진수")).with(xsrf()))
                .hasStatus(HttpStatus.NO_CONTENT);

        assertThat(leave(minjiToken)).hasStatus(HttpStatus.UNAUTHORIZED);
    }

    @Test
    @DisplayName("나가면 커밋할 때 내보내기와 같은 알림을 보낸다. 다시 부르거나 만든 사람이 부르면 알리지 않는다")
    void notifiesRealtime() throws Exception {
        try (Connection listener = dataSource.getConnection()) {
            try (Statement statement = listener.createStatement()) {
                statement.execute("listen " + RealtimeAccessNotifier.CHANNEL);
            }
            try {
                PGConnection pg = listener.unwrap(PGConnection.class);

                assertThat(leave(ownerToken)).hasStatus(HttpStatus.FORBIDDEN);
                assertThat(leave(minjiToken)).hasStatus(HttpStatus.NO_CONTENT);
                assertThat(payloads(pg)).containsExactly(tripId + ":" + minji);

                assertThat(leave(minjiToken)).hasStatus(HttpStatus.NO_CONTENT);
                assertThat(payloads(pg)).isEmpty();
            } finally {
                try (Statement statement = listener.createStatement()) {
                    statement.execute("unlisten *");
                }
            }
        }
    }

    // --- 도우미 ---

    /** 이 여행에 대한 알림만 모은다. 다른 테스트가 동시에 낸 알림은 거른다. */
    private List<String> payloads(PGConnection pg) throws Exception {
        List<String> found = new ArrayList<>();
        PGNotification[] notifications = pg.getNotifications(2_000);
        if (notifications != null) {
            for (PGNotification notification : notifications) {
                if (notification.getParameter().startsWith(tripId.toString())) {
                    found.add(notification.getParameter());
                }
            }
        }
        return found;
    }

    private MvcTestResult leave(String token) {
        return mvc.post().uri("/api/trips/{id}/leave", tripId).header("Authorization", "Bearer " + token).exchange();
    }

    private MvcTestResult getTrip(String token) {
        return mvc.get().uri("/api/trips/{id}", tripId).header("Authorization", "Bearer " + token).exchange();
    }

    private MvcTestResult join(String code, String json) {
        return mvc.post().uri("/api/invites/{code}/join", code)
                .contentType(MediaType.APPLICATION_JSON).content(json).exchange();
    }
}
