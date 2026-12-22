package com.tripcanvas.api;

import static org.assertj.core.api.Assertions.assertThat;

import com.tripcanvas.api.invite.Invite;
import com.tripcanvas.api.invite.InviteRole;
import com.tripcanvas.api.participant.Participant;
import com.tripcanvas.api.trip.Trip;
import jakarta.persistence.EntityManager;
import java.time.LocalDate;
import java.util.List;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.transaction.annotation.Transactional;

/** PostgreSQL 컨테이너에 붙어 컨텍스트가 뜨고, Flyway가 돌고, 엔티티가 테이블과 맞는지 본다. */
@ApiIntegrationTest
class ApiApplicationTests {

    @Autowired
    MockMvcTester mvc;

    @Autowired
    Flyway flyway;

    @Autowired
    JdbcTemplate jdbc;

    @Autowired
    EntityManager em;

    @Test
    @DisplayName("헬스 체크가 DB까지 확인하고 UP을 돌려준다")
    void healthIsUp() {
        assertThat(mvc.get().uri("/actuator/health"))
                .hasStatusOk()
                .bodyJson()
                .extractingPath("$.status")
                .isEqualTo("UP");
    }

    @Test
    @DisplayName("Prometheus가 로그인 없이 지표를 긁어 간다")
    void prometheusScrapesWithoutLogin() {
        mvc.get().uri("/api/me").exchange();

        assertThat(mvc.get().uri("/actuator/prometheus"))
                .hasStatusOk()
                .bodyText()
                .contains("jvm_memory_used_bytes", "hikaricp_connections_active",
                        "http_server_requests_seconds_bucket");
    }

    @Test
    @DisplayName("Flyway가 마이그레이션을 모두 적용해 열세 테이블을 만든다")
    void flywayCreatesTables() {
        assertThat(flyway.info().pending()).isEmpty();
        assertThat(flyway.info().current().getVersion().getVersion()).isEqualTo("17");

        List<String> tables = jdbc.queryForList(
                "select table_name from information_schema.tables where table_schema = 'public'",
                String.class);
        assertThat(tables).contains("trip", "participant", "invite", "yjs_document", "trip_summary",
                "link_preview", "photo", "trip_photo_cleanup", "route_call_count", "trip_recap",
                "trip_recap_photo", "kakao_unlink", "push_subscription", "terms_consent");
    }

    @Test
    @Transactional
    @DisplayName("여행, 만든 사람, 초대를 저장하고 다시 읽는다")
    void savesTripWithOwnerAndInvite() {
        Trip trip = new Trip("부산 2박 3일", LocalDate.of(2027, 3, 14), LocalDate.of(2027, 3, 16), "부산", "KR");
        em.persist(trip);
        Participant owner = new Participant(trip, "나", "#2563EB", 1234567890L, InviteRole.EDIT);
        em.persist(owner);
        trip.setCreatedBy(owner);
        em.persist(new Invite(trip, "edit-token", InviteRole.EDIT, null));
        em.flush();
        em.clear();

        Trip found = em.find(Trip.class, trip.getId());
        assertThat(found.getTitle()).isEqualTo("부산 2박 3일");
        assertThat(found.getCreatedBy().getId()).isEqualTo(owner.getId());
        assertThat(found.getCreatedBy().getKakaoAccountId()).isEqualTo(1234567890L);
        assertThat(found.getCreatedBy().getRole()).isEqualTo(InviteRole.EDIT);

        Invite invite = em.createQuery("select i from Invite i where i.token = :token", Invite.class)
                .setParameter("token", "edit-token")
                .getSingleResult();
        assertThat(invite.getRole()).isEqualTo(InviteRole.EDIT);
        assertThat(invite.getTrip().getId()).isEqualTo(trip.getId());
    }
}
