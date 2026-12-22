package com.tripcanvas.api.trip;

import static com.tripcanvas.api.TestSupport.body;
import static com.tripcanvas.api.TestSupport.kakaoLogin;
import static com.tripcanvas.api.TestSupport.newKakaoId;
import static com.tripcanvas.api.TestSupport.read;
import static com.tripcanvas.api.TestSupport.readUuid;
import static com.tripcanvas.api.TestSupport.verifiedClaims;
import static com.tripcanvas.api.TestSupport.xsrf;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.jayway.jsonpath.JsonPath;
import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.participant.RealtimeAccessNotifier;
import java.sql.Connection;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import javax.sql.DataSource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.postgresql.PGConnection;
import org.postgresql.PGNotification;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** 초대 링크 새로 만들기·닫기, 참여자 내보내기, 여행 지우기(결정 0036). 모두 만든 사람의 세션으로 부른다. */
@ApiIntegrationTest
class TripManageApiTest {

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

    // --- 초대 링크 ---

    @Test
    @DisplayName("POST /api/trips/{id}/invites: 그 권한의 링크를 새로 만들고 이전 링크는 410이 된다. 들어온 사람의 토큰은 그대로다")
    void renewInvite() {
        MvcTestResult result = renew("EDIT");

        assertThat(result).hasStatusOk();
        String newEdit = read(result, "$.edit");
        assertThat(newEdit).hasSize(43).isNotEqualTo(editCode);
        assertThat(read(result, "$.view")).isEqualTo(viewCode);
        assertThat(mvc.get().uri("/api/invites/{code}", editCode))
                .hasStatus(HttpStatus.GONE).bodyJson().extractingPath("$.code").isEqualTo("INVITE_EXPIRED");
        assertThat(mvc.get().uri("/api/invites/{code}", newEdit))
                .hasStatusOk().bodyJson().extractingPath("$.role").isEqualTo("EDIT");
        assertThat(mvc.get().uri("/api/invites/{code}", viewCode)).hasStatusOk();
        assertThat(codes()).bodyJson().isStrictlyEqualTo("""
                {"edit": "%s", "view": "%s"}
                """.formatted(newEdit, viewCode));
        assertThat(getTrip(minjiToken)).hasStatusOk();
    }

    @Test
    @DisplayName("DELETE /api/trips/{id}/invites/{role}: 그 권한의 링크를 닫는다. 새로 만들면 다시 열린다")
    void closeInvite() {
        MvcTestResult result = close("VIEW");

        assertThat(result).hasStatusOk().bodyJson().isStrictlyEqualTo("""
                {"edit": "%s", "view": null}
                """.formatted(editCode));
        assertThat(mvc.get().uri("/api/invites/{code}", viewCode))
                .hasStatus(HttpStatus.GONE).bodyJson().extractingPath("$.code").isEqualTo("INVITE_EXPIRED");
        assertThat(join(viewCode, "{\"nickname\": \"준호\", \"color\": \"#047857\"}")).hasStatus(HttpStatus.GONE);
        assertThat(codes()).bodyJson().extractingPath("$.view").isNull();
        // 닫은 링크를 또 닫아도 된다.
        assertThat(close("VIEW")).hasStatusOk();

        String reopened = read(renew("VIEW"), "$.view");
        assertThat(reopened).isNotEqualTo(viewCode);
        assertThat(mvc.get().uri("/api/invites/{code}", reopened)).hasStatusOk();
    }

    @Test
    @DisplayName("링크 권한이 EDIT·VIEW가 아니거나 없으면 400")
    void inviteRoleValidation() {
        assertValidation(mvc.post().uri("/api/trips/{id}/invites", tripId).with(kakaoLogin(owner, "진수"))
                .with(xsrf()).contentType(MediaType.APPLICATION_JSON).content("{\"role\": \"ADMIN\"}").exchange());
        assertValidation(mvc.post().uri("/api/trips/{id}/invites", tripId).with(kakaoLogin(owner, "진수"))
                .with(xsrf()).contentType(MediaType.APPLICATION_JSON).content("{}").exchange());
        assertValidation(mvc.post().uri("/api/trips/{id}/invites", tripId).with(kakaoLogin(owner, "진수"))
                .with(xsrf()).contentType(MediaType.APPLICATION_JSON).content("{\"role\": \"edit\"}").exchange());
        assertValidation(close("ADMIN"));
        assertThat(codes()).bodyJson().isStrictlyEqualTo("""
                {"edit": "%s", "view": "%s"}
                """.formatted(editCode, viewCode));
    }

    // --- 참여자 내보내기 ---

    @Test
    @DisplayName("DELETE /api/trips/{id}/participants/{pid}: 내보내면 토큰이 401, 초대 화면과 내 여행 목록에서 빠지고, 참여자 목록에는 removed로 남는다")
    void removeParticipant() {
        assertThat(getTrip(minjiToken)).hasStatusOk();

        assertThat(remove(minji)).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(getTrip(minjiToken)).hasStatus(HttpStatus.UNAUTHORIZED)
                .bodyJson().extractingPath("$.code").isEqualTo("UNAUTHORIZED");
        assertThat(jdbc.queryForObject("select removed_at is not null from participant where id = ?", Boolean.class,
                minji)).isTrue();
        // 남은 표와 핀의 이름을 찾도록 참여자 목록에는 남는다.
        assertThat(mvc.get().uri("/api/trips/{id}/participants", tripId).header("Authorization", "Bearer " + ownerToken))
                .hasStatusOk().bodyJson().isStrictlyEqualTo("""
                        [{"id": "%s", "nickname": "진수", "color": "#2563EB", "owner": true, "removed": false, "role": "EDIT"},
                         {"id": "%s", "nickname": "민지", "color": "#DB2777", "owner": false, "removed": true, "role": "EDIT"}]
                        """.formatted(ownerId, minji));
        assertThat(JsonPath.<List<String>>read(body(mvc.get().uri("/api/invites/{code}", editCode).exchange()),
                "$.participants[*].nickname")).containsExactly("진수");
        List<Map<String, Object>> mine = JsonPath.read(
                body(mvc.get().uri("/api/trips").with(kakaoLogin(owner, "진수")).exchange()),
                "$[?(@.id == '%s')].participants[*]".formatted(tripId));
        assertThat(mine).extracting(p -> p.get("nickname")).containsExactly("진수");
    }

    @Test
    @DisplayName("내보낸 사람은 이름을 골라 다시 들어올 수 없다(404). 링크가 있으면 새 참여자로 처음 고른 색을 다시 고른다(결정 0091)")
    void removedCannotRejoinByName() {
        assertThat(remove(minji)).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(join(editCode, "{\"participantId\": \"%s\"}".formatted(minji)))
                .hasStatus(HttpStatus.NOT_FOUND).bodyJson().extractingPath("$.code").isEqualTo("NOT_FOUND");
        MvcTestResult again = join(editCode, "{\"nickname\": \"민지\", \"color\": \"#DB2777\"}");
        assertThat(again).hasStatusOk();
        assertThat(readUuid(again, "$.participantId")).isNotEqualTo(minji);
        // 지금 있는 사람끼리는 여전히 겹치지 않는다.
        assertThat(join(editCode, "{\"nickname\": \"수아\", \"color\": \"#DB2777\"}"))
                .hasStatus(HttpStatus.CONFLICT).bodyJson().extractingPath("$.code").isEqualTo("COLOR_TAKEN");
        // 여행 화면의 목록에는 내보낸 민지와 새 민지가 같은 색으로 함께 있다. 화면이 내보낸 사람을 회색으로 그린다.
        assertThat(JsonPath.<List<Map<String, Object>>>read(body(mvc.get().uri("/api/trips/{id}/participants", tripId)
                        .header("Authorization", "Bearer " + ownerToken).exchange()), "$[?(@.color == '#DB2777')]"))
                .extracting(p -> p.get("removed")).containsExactly(true, false);
    }

    @Test
    @DisplayName("6명이 찬 여행에서 한 사람을 내보내면 새 사람을 받는다. 지금 있는 사람만 센다(결정 0091)")
    void removedFreesSeat() {
        String[] colors = {"#047857", "#B45309", "#7048E8", "#0E7490"};
        for (int i = 0; i < colors.length; i++) {
            assertThat(join(editCode, "{\"nickname\": \"친구%d\", \"color\": \"%s\"}".formatted(i, colors[i])))
                    .hasStatusOk();
        }
        assertThat(join(editCode, "{\"nickname\": \"일곱째\", \"color\": \"#DB2777\"}"))
                .hasStatus(HttpStatus.CONFLICT).bodyJson().extractingPath("$.code").isEqualTo("NO_COLOR_LEFT");

        assertThat(remove(minji)).hasStatus(HttpStatus.NO_CONTENT);

        assertThat(join(editCode, "{\"nickname\": \"일곱째\", \"color\": \"#DB2777\"}")).hasStatusOk();
        assertThat(join(editCode, "{\"nickname\": \"여덟째\", \"color\": \"#047857\"}"))
                .hasStatus(HttpStatus.CONFLICT).bodyJson().extractingPath("$.code").isEqualTo("NO_COLOR_LEFT");
        assertThat(count("select count(*) from participant where trip_id = ? and removed_at is null", tripId))
                .isEqualTo(6);
    }

    @Test
    @DisplayName("만든 사람은 내보낼 수 없고(403), 없는 참여자·다른 여행의 참여자·이미 내보낸 참여자는 404")
    void removeRules() {
        assertThat(remove(ownerId)).hasStatus(HttpStatus.FORBIDDEN)
                .bodyJson().extractingPath("$.code").isEqualTo("FORBIDDEN");
        assertThat(remove(UUID.randomUUID())).hasStatus(HttpStatus.NOT_FOUND)
                .bodyJson().extractingPath("$.code").isEqualTo("NOT_FOUND");
        UUID othersOwner = UUID.fromString(verifiedClaims(read(mvc.post().uri("/api/trips")
                .with(kakaoLogin(newKakaoId(), "남")).with(xsrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\": \"남\", \"startDate\": \"2027-03-14\", \"endDate\": \"2027-03-14\", \"region\": \"서울\"}")
                .exchange(), "$.participantToken")).getSubject());
        assertThat(remove(othersOwner)).hasStatus(HttpStatus.NOT_FOUND);

        assertThat(remove(minji)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(remove(minji)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(getTrip(ownerToken)).hasStatusOk();
    }

    // --- 여행 지우기 ---

    @Test
    @DisplayName("DELETE /api/trips/{id}: 여행, 참여자, 초대, 요약, Yjs 저장본(여행 문서와 핀 페이지)을 함께 지운다. 남의 여행 저장본은 남는다")
    void deleteTrip() {
        UUID otherTrip = readUuid(mvc.post().uri("/api/trips")
                .with(kakaoLogin(owner, "진수")).with(xsrf()).contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\": \"남길 여행\", \"startDate\": \"2027-03-14\", \"endDate\": \"2027-03-14\", \"region\": \"서울\"}")
                .exchange(), "$.trip.id");
        String pageName = "page:%s:%s".formatted(tripId, UUID.randomUUID());
        storeDocument("trip:" + tripId);
        storeDocument(pageName);
        storeDocument("trip:" + otherTrip);
        jdbc.update("insert into trip_summary (trip_id, pin_count, updated_at) values (?, 3, now())", tripId);

        assertThat(mvc.delete().uri("/api/trips/{id}", tripId).with(kakaoLogin(owner, "진수")).with(xsrf()))
                .hasStatus(HttpStatus.NO_CONTENT);

        assertThat(count("select count(*) from trip where id = ?", tripId)).isZero();
        assertThat(count("select count(*) from participant where trip_id = ?", tripId)).isZero();
        assertThat(count("select count(*) from invite where trip_id = ?", tripId)).isZero();
        assertThat(count("select count(*) from trip_summary where trip_id = ?", tripId)).isZero();
        assertThat(count("select count(*) from yjs_document where name in (?, ?)", "trip:" + tripId, pageName))
                .isZero();
        assertThat(count("select count(*) from yjs_document where name = ?", "trip:" + otherTrip)).isOne();

        assertThat(getTrip(ownerToken)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(getTrip(minjiToken)).hasStatus(HttpStatus.UNAUTHORIZED);
        assertThat(mvc.get().uri("/api/invites/{code}", editCode)).hasStatus(HttpStatus.NOT_FOUND);
        assertThat(JsonPath.<List<String>>read(
                body(mvc.get().uri("/api/trips").with(kakaoLogin(owner, "진수")).exchange()), "$[*].id"))
                .containsExactly(otherTrip.toString());
        assertThat(mvc.post().uri("/api/trips/{id}/token", tripId).with(kakaoLogin(owner, "진수")).with(xsrf()))
                .hasStatus(HttpStatus.NOT_FOUND);
    }

    @Test
    @DisplayName("지운 여행의 문서를 늦게 저장하려 해도 외래 키가 막는다")
    void documentNeedsTrip() {
        assertThatThrownBy(() -> storeDocument("trip:" + UUID.randomUUID()))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    // --- 권한 ---

    @Test
    @DisplayName("만든 사람이 아니면 403, 없는 여행이면 404, CSRF가 없으면 403. 아무것도 바뀌지 않는다")
    void ownerOnly() {
        long stranger = newKakaoId();
        assertForbidden(mvc.post().uri("/api/trips/{id}/invites", tripId).with(kakaoLogin(stranger, "남"))
                .with(xsrf()).contentType(MediaType.APPLICATION_JSON).content("{\"role\": \"EDIT\"}").exchange());
        assertForbidden(mvc.delete().uri("/api/trips/{id}/invites/{role}", tripId, "EDIT")
                .with(kakaoLogin(stranger, "남")).with(xsrf()).exchange());
        assertForbidden(mvc.delete().uri("/api/trips/{id}/participants/{pid}", tripId, minji)
                .with(kakaoLogin(stranger, "남")).with(xsrf()).exchange());
        assertForbidden(mvc.delete().uri("/api/trips/{id}", tripId)
                .with(kakaoLogin(stranger, "남")).with(xsrf()).exchange());

        // CSRF 토큰 없이
        assertForbidden(mvc.post().uri("/api/trips/{id}/invites", tripId).with(kakaoLogin(owner, "진수"))
                .contentType(MediaType.APPLICATION_JSON).content("{\"role\": \"EDIT\"}").exchange());
        assertForbidden(mvc.delete().uri("/api/trips/{id}/invites/{role}", tripId, "EDIT")
                .with(kakaoLogin(owner, "진수")).exchange());
        assertForbidden(mvc.delete().uri("/api/trips/{id}/participants/{pid}", tripId, minji)
                .with(kakaoLogin(owner, "진수")).exchange());
        assertForbidden(mvc.delete().uri("/api/trips/{id}", tripId).with(kakaoLogin(owner, "진수")).exchange());

        // 참여자 토큰으로는 부를 수 없다(세션 체인이라 401).
        assertThat(mvc.delete().uri("/api/trips/{id}", tripId).header("Authorization", "Bearer " + ownerToken)
                .with(xsrf())).hasStatus(HttpStatus.UNAUTHORIZED);

        UUID missing = UUID.randomUUID();
        assertThat(mvc.delete().uri("/api/trips/{id}", missing).with(kakaoLogin(owner, "진수")).with(xsrf()))
                .hasStatus(HttpStatus.NOT_FOUND).bodyJson().extractingPath("$.code").isEqualTo("NOT_FOUND");
        assertThat(mvc.post().uri("/api/trips/{id}/invites", missing).with(kakaoLogin(owner, "진수")).with(xsrf())
                .contentType(MediaType.APPLICATION_JSON).content("{\"role\": \"EDIT\"}"))
                .hasStatus(HttpStatus.NOT_FOUND);

        assertThat(codes()).bodyJson().isStrictlyEqualTo("""
                {"edit": "%s", "view": "%s"}
                """.formatted(editCode, viewCode));
        assertThat(getTrip(minjiToken)).hasStatusOk();
        assertThat(count("select count(*) from trip where id = ?", tripId)).isOne();
    }

    // --- 실시간 서버 알림 ---

    @Test
    @DisplayName("내보내기와 여행 지우기는 커밋할 때 tripcanvas_access로 알린다. 실패한 요청은 알리지 않는다")
    void notifiesRealtime() throws Exception {
        try (Connection listener = dataSource.getConnection()) {
            try (Statement statement = listener.createStatement()) {
                statement.execute("listen " + RealtimeAccessNotifier.CHANNEL);
            }
            try {
                PGConnection pg = listener.unwrap(PGConnection.class);

                assertThat(remove(ownerId)).hasStatus(HttpStatus.FORBIDDEN);
                assertThat(remove(minji)).hasStatus(HttpStatus.NO_CONTENT);
                assertThat(payloads(pg)).containsExactly(tripId + ":" + minji);

                assertThat(mvc.delete().uri("/api/trips/{id}", tripId).with(kakaoLogin(owner, "진수")).with(xsrf()))
                        .hasStatus(HttpStatus.NO_CONTENT);
                assertThat(payloads(pg)).containsExactly(tripId.toString());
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

    private void storeDocument(String name) {
        jdbc.update("insert into yjs_document (name, state) values (?, ?)", name, new byte[] {0, 0});
    }

    private int count(String sql, Object... args) {
        return jdbc.queryForObject(sql, Integer.class, args);
    }

    private MvcTestResult renew(String role) {
        return mvc.post().uri("/api/trips/{id}/invites", tripId).with(kakaoLogin(owner, "진수")).with(xsrf())
                .contentType(MediaType.APPLICATION_JSON).content("{\"role\": \"%s\"}".formatted(role)).exchange();
    }

    private MvcTestResult close(String role) {
        return mvc.delete().uri("/api/trips/{id}/invites/{role}", tripId, role)
                .with(kakaoLogin(owner, "진수")).with(xsrf()).exchange();
    }

    private MvcTestResult codes() {
        return mvc.get().uri("/api/trips/{id}/invites", tripId).with(kakaoLogin(owner, "진수")).exchange();
    }

    private MvcTestResult remove(UUID participantId) {
        return mvc.delete().uri("/api/trips/{id}/participants/{pid}", tripId, participantId)
                .with(kakaoLogin(owner, "진수")).with(xsrf()).exchange();
    }

    private MvcTestResult getTrip(String token) {
        return mvc.get().uri("/api/trips/{id}", tripId).header("Authorization", "Bearer " + token).exchange();
    }

    private MvcTestResult join(String code, String json) {
        return mvc.post().uri("/api/invites/{code}/join", code)
                .contentType(MediaType.APPLICATION_JSON).content(json).exchange();
    }

    private static void assertValidation(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.BAD_REQUEST)
                .bodyJson().extractingPath("$.code").isEqualTo("VALIDATION");
    }

    private static void assertForbidden(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.FORBIDDEN)
                .bodyJson().extractingPath("$.code").isEqualTo("FORBIDDEN");
    }
}
