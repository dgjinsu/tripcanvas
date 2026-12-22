package com.tripcanvas.api.invite;

import static com.tripcanvas.api.TestSupport.body;
import static com.tripcanvas.api.TestSupport.kakaoLogin;
import static com.tripcanvas.api.TestSupport.newKakaoId;
import static com.tripcanvas.api.TestSupport.read;
import static com.tripcanvas.api.TestSupport.readUuid;
import static com.tripcanvas.api.TestSupport.verifiedClaims;
import static com.tripcanvas.api.TestSupport.xsrf;
import static org.assertj.core.api.Assertions.assertThat;

import com.jayway.jsonpath.JsonPath;
import com.nimbusds.jwt.JWTClaimsSet;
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
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;

/** 초대 링크로 들어오는 사람. 로그인과 CSRF 없이 부른다. */
@ApiIntegrationTest
class InviteApiTest {

    @Autowired
    MockMvcTester mvc;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    DataSource dataSource;

    UUID tripId;
    UUID ownerId;
    String editCode;
    String viewCode;

    @BeforeEach
    void createTrip() {
        long owner = newKakaoId();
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
        ownerId = UUID.fromString(verifiedClaims(read(created, "$.participantToken")).getSubject());

        MvcTestResult codes = mvc.get().uri("/api/trips/{id}/invites", tripId).with(kakaoLogin(owner, "진수")).exchange();
        editCode = read(codes, "$.edit");
        viewCode = read(codes, "$.view");
    }

    // --- 초대 화면 정보 ---

    @Test
    @DisplayName("GET /api/invites/{code}: 여행, 링크 권한, 참여자, 장소 수를 준다")
    void view() {
        jdbc.update("insert into trip_summary (trip_id, pin_count, updated_at) values (?, ?, now())", tripId, 15);

        MvcTestResult result = mvc.get().uri("/api/invites/{code}", viewCode).exchange();

        assertThat(result).hasStatusOk().bodyJson().isStrictlyEqualTo("""
                {
                  "trip": {"id": "%s", "title": "부산 2박 3일", "startDate": "2027-03-14", "endDate": "2027-03-16",
                           "region": "부산", "country": "KR", "timeZone": null},
                  "role": "VIEW",
                  "participants": [{"id": "%s", "nickname": "진수", "color": "#2563EB", "owner": true,
                                    "removed": false, "role": "EDIT"}],
                  "pinCount": 15
                }
                """.formatted(tripId, ownerId));
        assertThat(mvc.get().uri("/api/invites/{code}", editCode))
                .hasStatusOk().bodyJson().extractingPath("$.role").isEqualTo("EDIT");
    }

    @Test
    @DisplayName("초대 화면과 참여자 목록에서 만든 사람만 owner=true다")
    void onlyOwnerIsMarked() {
        MvcTestResult joined = join(editCode, "{\"nickname\": \"민지\", \"color\": \"#DB2777\"}");
        UUID minji = readUuid(joined, "$.participantId");

        String expected = """
                [{"id": "%s", "nickname": "진수", "color": "#2563EB", "owner": true, "removed": false, "role": "EDIT"},
                 {"id": "%s", "nickname": "민지", "color": "#DB2777", "owner": false, "removed": false, "role": "EDIT"}]
                """.formatted(ownerId, minji);
        assertThat(mvc.get().uri("/api/invites/{code}", viewCode))
                .hasStatusOk().bodyJson().extractingPath("$.participants").isEqualTo(JsonPath.parse(expected).json());
        assertThat(mvc.get().uri("/api/trips/{id}/participants", tripId)
                .header("Authorization", "Bearer " + read(joined, "$.participantToken")))
                .hasStatusOk().bodyJson().isStrictlyEqualTo(expected);
    }

    @Test
    @DisplayName("trip_summary에 행이 없으면 장소 수는 0이다")
    void pinCountDefaultsToZero() {
        assertThat(mvc.get().uri("/api/invites/{code}", editCode))
                .hasStatusOk().bodyJson().extractingPath("$.pinCount").isEqualTo(0);
    }

    @Test
    @DisplayName("없는 초대 코드면 404")
    void unknownCode() {
        assertThat(mvc.get().uri("/api/invites/{code}", "no-such-code"))
                .hasStatus(HttpStatus.NOT_FOUND).bodyJson().extractingPath("$.code").isEqualTo("NOT_FOUND");
        assertThat(join("no-such-code", "{\"nickname\": \"민지\", \"color\": \"#DB2777\"}"))
                .hasStatus(HttpStatus.NOT_FOUND).bodyJson().extractingPath("$.code").isEqualTo("NOT_FOUND");
    }

    @Test
    @DisplayName("만료된 초대는 보기와 들어오기 모두 410")
    void expiredInvite() {
        jdbc.update("update invite set expires_at = now() - interval '1 minute' where token = ?", editCode);

        assertThat(mvc.get().uri("/api/invites/{code}", editCode))
                .hasStatus(HttpStatus.GONE)
                .hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .bodyJson().extractingPath("$.code").isEqualTo("INVITE_EXPIRED");
        assertThat(join(editCode, "{\"nickname\": \"민지\", \"color\": \"#DB2777\"}"))
                .hasStatus(HttpStatus.GONE).bodyJson().extractingPath("$.code").isEqualTo("INVITE_EXPIRED");
        assertThat(participantCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("만료일이 아직 오지 않은 초대는 열린다")
    void notYetExpiredInvite() {
        jdbc.update("update invite set expires_at = now() + interval '1 day' where token = ?", editCode);

        assertThat(mvc.get().uri("/api/invites/{code}", editCode)).hasStatusOk();
    }

    // --- 새로 들어오기 ---

    @Test
    @DisplayName("처음 들어오면 새 참여자가 생기고, 링크 권한의 토큰을 받는다. CSRF 토큰은 필요 없다")
    void joinAsNew() {
        MvcTestResult result = join(viewCode, "{\"nickname\": \"  민지 \", \"color\": \"#db2777\"}");

        assertThat(result).hasStatusOk();
        UUID participantId = readUuid(result, "$.participantId");
        assertThat(read(result, "$.tripId")).isEqualTo(tripId.toString());
        assertThat(read(result, "$.role")).isEqualTo("VIEW");
        JWTClaimsSet claims = verifiedClaims(read(result, "$.participantToken"));
        assertThat(claims.getSubject()).isEqualTo(participantId.toString());
        assertThat(claims.getClaim("trip")).isEqualTo(tripId.toString());
        assertThat(claims.getClaim("role")).isEqualTo("VIEW");

        Map<String, Object> row = jdbc.queryForMap(
                "select nickname, color, kakao_account_id from participant where id = ?", participantId);
        assertThat(row).containsEntry("nickname", "민지").containsEntry("color", "#DB2777")
                .containsEntry("kakao_account_id", null);

        // 받은 토큰으로 참여자 목록을 부른다.
        MvcTestResult members = mvc.get().uri("/api/trips/{id}/participants", tripId)
                .header("Authorization", "Bearer " + read(result, "$.participantToken"))
                .exchange();
        List<String> nicknames = JsonPath.read(body(members), "$[*].nickname");
        assertThat(nicknames).containsExactly("진수", "민지");
    }

    @Test
    @DisplayName("이미 쓰는 색이면 409 COLOR_TAKEN. 만든 사람의 색도 쓸 수 없다")
    void colorTaken() {
        assertThat(join(editCode, "{\"nickname\": \"민지\", \"color\": \"#DB2777\"}")).hasStatusOk();

        assertThat(join(editCode, "{\"nickname\": \"수아\", \"color\": \"#DB2777\"}"))
                .hasStatus(HttpStatus.CONFLICT).bodyJson().extractingPath("$.code").isEqualTo("COLOR_TAKEN");
        assertThat(join(editCode, "{\"nickname\": \"수아\", \"color\": \"#2563EB\"}"))
                .hasStatus(HttpStatus.CONFLICT).bodyJson().extractingPath("$.code").isEqualTo("COLOR_TAKEN");
        assertThat(participantCount()).isEqualTo(2);
    }

    @Test
    @DisplayName("6명이 차면 7번째는 409 NO_COLOR_LEFT")
    void noColorLeft() {
        String[] colors = {"#DB2777", "#047857", "#B45309", "#7048E8", "#0E7490"};
        for (int i = 0; i < colors.length; i++) {
            assertThat(join(editCode, "{\"nickname\": \"친구%d\", \"color\": \"%s\"}".formatted(i, colors[i])))
                    .hasStatusOk();
        }
        assertThat(participantCount()).isEqualTo(6);

        assertThat(join(editCode, "{\"nickname\": \"일곱째\", \"color\": \"#DB2777\"}"))
                .hasStatus(HttpStatus.CONFLICT).bodyJson().extractingPath("$.code").isEqualTo("NO_COLOR_LEFT");
        assertThat(participantCount()).isEqualTo(6);
    }

    @Test
    @DisplayName("DB도 같은 여행에서 색이 겹치는 것을 막는다")
    void uniqueColorIndex() {
        assertThat(join(editCode, "{\"nickname\": \"민지\", \"color\": \"#DB2777\"}")).hasStatusOk();

        org.assertj.core.api.Assertions.assertThatThrownBy(() -> jdbc.update(
                        "insert into participant (id, trip_id, nickname, color) values (?, ?, ?, ?)",
                        UUID.randomUUID(), tripId, "몰래", "#DB2777"))
                .isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class);

        // 나간 사람과 내보낸 사람의 색은 막지 않는다(결정 0091).
        jdbc.update("update participant set removed_at = now() where trip_id = ? and color = '#DB2777'", tripId);
        jdbc.update("insert into participant (id, trip_id, nickname, color) values (?, ?, ?, ?)",
                UUID.randomUUID(), tripId, "새 사람", "#DB2777");
        assertThat(participantCount()).isEqualTo(3);
    }

    @Test
    @DisplayName("입력 규칙: 닉네임 1~30자, 색은 6개 중 하나, 두 방식을 섞지 않는다")
    void joinValidation() {
        assertValidation(join(editCode, "{\"nickname\": \"   \", \"color\": \"#DB2777\"}"));
        assertValidation(join(editCode, "{\"nickname\": \"%s\", \"color\": \"#DB2777\"}".formatted("가".repeat(31))));
        assertValidation(join(editCode, "{\"nickname\": \"민지\"}"));
        assertValidation(join(editCode, "{\"nickname\": \"민지\", \"color\": \"#000000\"}"));
        assertValidation(join(editCode, "{\"nickname\": \"민지\", \"color\": \"#DB2777\", \"participantId\": \"%s\"}"
                .formatted(ownerId)));
        assertValidation(join(editCode, "{\"participantId\": \"not-a-uuid\"}"));
        assertValidation(join(editCode, "not json"));
        assertThat(participantCount()).isEqualTo(1);

        assertThat(join(editCode, "{\"nickname\": \"%s\", \"color\": \"#DB2777\"}".formatted("가".repeat(30))))
                .hasStatusOk();
    }

    // --- 다시 들어오기 ---

    @Test
    @DisplayName("다시 들어오면 새 행을 만들지 않고 고른 참여자의 토큰을 준다. 권한은 이번 링크를 따른다")
    void rejoin() {
        UUID minji = readUuid(join(editCode, "{\"nickname\": \"민지\", \"color\": \"#DB2777\"}"), "$.participantId");
        assertThat(participantCount()).isEqualTo(2);

        MvcTestResult viaView = join(viewCode, "{\"participantId\": \"%s\"}".formatted(minji));

        assertThat(viaView).hasStatusOk();
        assertThat(participantCount()).isEqualTo(2);
        assertThat(read(viaView, "$.participantId")).isEqualTo(minji.toString());
        assertThat(read(viaView, "$.role")).isEqualTo("VIEW");
        JWTClaimsSet viewClaims = verifiedClaims(read(viaView, "$.participantToken"));
        assertThat(viewClaims.getSubject()).isEqualTo(minji.toString());
        assertThat(viewClaims.getClaim("role")).isEqualTo("VIEW");

        MvcTestResult viaEdit = join(editCode, "{\"participantId\": \"%s\"}".formatted(minji));

        assertThat(viaEdit).hasStatusOk();
        assertThat(participantCount()).isEqualTo(2);
        assertThat(read(viaEdit, "$.role")).isEqualTo("EDIT");
        assertThat(verifiedClaims(read(viaEdit, "$.participantToken")).getClaim("role")).isEqualTo("EDIT");
    }

    // --- 참여자 행의 권한 (결정 0103) ---

    @Test
    @DisplayName("참여자 행에 들어온 링크의 권한을 적는다. 만든 사람은 EDIT이다")
    void storesRoleOfLink() {
        UUID minji = readUuid(join(editCode, "{\"nickname\": \"민지\", \"color\": \"#DB2777\"}"), "$.participantId");
        MvcTestResult mom = join(viewCode, "{\"nickname\": \"엄마\", \"color\": \"#047857\"}");
        UUID momId = readUuid(mom, "$.participantId");

        String expected = """
                [{"id": "%s", "nickname": "진수", "color": "#2563EB", "owner": true, "removed": false, "role": "EDIT"},
                 {"id": "%s", "nickname": "민지", "color": "#DB2777", "owner": false, "removed": false, "role": "EDIT"},
                 {"id": "%s", "nickname": "엄마", "color": "#047857", "owner": false, "removed": false, "role": "VIEW"}]
                """.formatted(ownerId, minji, momId);
        // 보기 권한의 토큰으로도 남의 권한까지 받는다. 인원은 보는 사람과 상관없이 같아야 한다.
        assertThat(mvc.get().uri("/api/trips/{id}/participants", tripId)
                .header("Authorization", "Bearer " + read(mom, "$.participantToken")))
                .hasStatusOk().bodyJson().isStrictlyEqualTo(expected);
        assertThat(mvc.get().uri("/api/invites/{code}", editCode))
                .hasStatusOk().bodyJson().extractingPath("$.participants").isEqualTo(JsonPath.parse(expected).json());
        assertThat(storedRole(momId)).isEqualTo("VIEW");
    }

    @Test
    @DisplayName("보기로 들어온 사람이 편집 링크로 이름을 골라 들어오면 EDIT으로 올린다. 토큰은 이번 링크를 따른다")
    void editLinkRaisesRole() {
        UUID mom = readUuid(join(viewCode, "{\"nickname\": \"엄마\", \"color\": \"#047857\"}"), "$.participantId");

        MvcTestResult viaEdit = join(editCode, "{\"participantId\": \"%s\"}".formatted(mom));

        assertThat(viaEdit).hasStatusOk();
        assertThat(storedRole(mom)).isEqualTo("EDIT");
        assertThat(verifiedClaims(read(viaEdit, "$.participantToken")).getClaim("role")).isEqualTo("EDIT");

        // 다시 보기 링크로 들어와도 내리지 않는다. 토큰만 보기다.
        MvcTestResult viaView = join(viewCode, "{\"participantId\": \"%s\"}".formatted(mom));

        assertThat(viaView).hasStatusOk();
        assertThat(storedRole(mom)).isEqualTo("EDIT");
        assertThat(read(viaView, "$.role")).isEqualTo("VIEW");
        assertThat(verifiedClaims(read(viaView, "$.participantToken")).getClaim("role")).isEqualTo("VIEW");
    }

    @Test
    @DisplayName("편집으로 들어온 사람은 보기 링크로 이름을 골라 들어와도 EDIT으로 남는다")
    void viewLinkKeepsEditRole() {
        UUID minji = readUuid(join(editCode, "{\"nickname\": \"민지\", \"color\": \"#DB2777\"}"), "$.participantId");

        assertThat(join(viewCode, "{\"participantId\": \"%s\"}".formatted(minji))).hasStatusOk();

        assertThat(storedRole(minji)).isEqualTo("EDIT");
    }

    @Test
    @DisplayName("권한을 올렸을 때만 tripcanvas_access로 알린다. 열린 화면이 참여자 목록을 다시 받는다")
    void raiseNotifiesRealtime() throws Exception {
        UUID mom = readUuid(join(viewCode, "{\"nickname\": \"엄마\", \"color\": \"#047857\"}"), "$.participantId");
        UUID minji = readUuid(join(editCode, "{\"nickname\": \"민지\", \"color\": \"#DB2777\"}"), "$.participantId");
        try (Connection listener = dataSource.getConnection()) {
            try (Statement statement = listener.createStatement()) {
                statement.execute("listen " + RealtimeAccessNotifier.CHANNEL);
            }
            try {
                PGConnection pg = listener.unwrap(PGConnection.class);

                assertThat(join(viewCode, "{\"participantId\": \"%s\"}".formatted(mom))).hasStatusOk();
                assertThat(join(editCode, "{\"participantId\": \"%s\"}".formatted(minji))).hasStatusOk();
                assertThat(payloads(pg)).isEmpty();

                assertThat(join(editCode, "{\"participantId\": \"%s\"}".formatted(mom))).hasStatusOk();
                assertThat(payloads(pg)).containsExactly(tripId + ":" + mom);

                // 이미 올린 사람은 다시 알리지 않는다.
                assertThat(join(editCode, "{\"participantId\": \"%s\"}".formatted(mom))).hasStatusOk();
                assertThat(payloads(pg)).isEmpty();
            } finally {
                try (Statement statement = listener.createStatement()) {
                    statement.execute("unlisten *");
                }
            }
        }
    }

    @Test
    @DisplayName("V16 전의 행처럼 권한 없이 넣은 행은 EDIT이다. EDIT과 VIEW 말고는 받지 않는다")
    void roleColumnDefaultsToEdit() {
        UUID old = UUID.randomUUID();
        jdbc.update("insert into participant (id, trip_id, nickname, color) values (?, ?, ?, ?)",
                old, tripId, "예전 사람", "#B45309");

        assertThat(storedRole(old)).isEqualTo("EDIT");
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> jdbc.update(
                        "update participant set role = 'ADMIN' where id = ?", old))
                .isInstanceOf(org.springframework.dao.DataIntegrityViolationException.class);
    }

    @Test
    @DisplayName("다시 들어오기: 6명이 차 있어도 된다")
    void rejoinWhenFull() {
        String[] colors = {"#DB2777", "#047857", "#B45309", "#7048E8", "#0E7490"};
        UUID first = null;
        for (int i = 0; i < colors.length; i++) {
            UUID id = readUuid(join(editCode, "{\"nickname\": \"친구%d\", \"color\": \"%s\"}".formatted(i, colors[i])),
                    "$.participantId");
            if (first == null) {
                first = id;
            }
        }

        assertThat(join(viewCode, "{\"participantId\": \"%s\"}".formatted(first))).hasStatusOk();
        assertThat(participantCount()).isEqualTo(6);
    }

    @Test
    @DisplayName("다시 들어오기: 만든 사람의 id로는 들어올 수 없다(403). 편집용·보기용 링크 모두")
    void ownerCannotBePicked() {
        assertThat(join(editCode, "{\"participantId\": \"%s\"}".formatted(ownerId)))
                .hasStatus(HttpStatus.FORBIDDEN).bodyJson().extractingPath("$.code").isEqualTo("FORBIDDEN");
        assertThat(join(viewCode, "{\"participantId\": \"%s\"}".formatted(ownerId)))
                .hasStatus(HttpStatus.FORBIDDEN).bodyJson().extractingPath("$.code").isEqualTo("FORBIDDEN");
        assertThat(participantCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("다시 들어오기: 다른 여행의 참여자나 없는 참여자는 404")
    void rejoinUnknownParticipant() {
        assertThat(join(editCode, "{\"participantId\": \"%s\"}".formatted(UUID.randomUUID())))
                .hasStatus(HttpStatus.NOT_FOUND).bodyJson().extractingPath("$.code").isEqualTo("NOT_FOUND");

        UUID otherTripsOwner = UUID.fromString(verifiedClaims(read(mvc.post().uri("/api/trips")
                .with(kakaoLogin(newKakaoId(), "남"))
                .with(xsrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"title\": \"남의 여행\", \"startDate\": \"2027-03-14\", \"endDate\": \"2027-03-14\", \"region\": \"서울\"}")
                .exchange(), "$.participantToken")).getSubject());
        assertThat(join(editCode, "{\"participantId\": \"%s\"}".formatted(otherTripsOwner)))
                .hasStatus(HttpStatus.NOT_FOUND);
    }

    // --- 도우미 ---

    private MvcTestResult join(String code, String json) {
        return mvc.post().uri("/api/invites/{code}/join", code)
                .contentType(MediaType.APPLICATION_JSON)
                .content(json)
                .exchange();
    }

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

    private String storedRole(UUID participantId) {
        return jdbc.queryForObject("select role from participant where id = ?", String.class, participantId);
    }

    private int participantCount() {
        return jdbc.queryForObject("select count(*) from participant where trip_id = ?", Integer.class, tripId);
    }

    private static void assertValidation(MvcTestResult result) {
        assertThat(result).hasStatus(HttpStatus.BAD_REQUEST)
                .hasContentTypeCompatibleWith(MediaType.APPLICATION_PROBLEM_JSON)
                .bodyJson().extractingPath("$.code").isEqualTo("VALIDATION");
    }
}
