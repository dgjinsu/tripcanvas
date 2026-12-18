package com.tripcanvas.api;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import org.springframework.boot.micrometer.metrics.test.autoconfigure.AutoConfigureMetrics;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;

/**
 * 실제 PostgreSQL 컨테이너에 붙는 통합 테스트. 모든 테스트 클래스가 이것만 쓰면 컨텍스트와 컨테이너를 하나로 나눠 쓴다.
 *
 * <p>카카오 키와 {@code JWT_SECRET}은 테스트 값이다. 루트 {@code .env}가 있어도 이 값이 이긴다.
 *
 * <p>참여자 토큰이 필요한 테스트는 {@link TestTrips}로 여행과 참여자 행을 넣고 토큰을 받는다.
 *
 * <p>사진 저장소는 {@link TestcontainersConfiguration}의 RustFS 컨테이너다.
 *
 * <p>카카오 서버는 {@link FakeKakaoConfiguration}이, 링크 미리보기가 읽는 사이트와 DNS는 {@link FakeSitesConfiguration}이 흉내 낸다.
 * Anthropic API는 {@link FakeClaudeConfiguration}이 흉내 낸다.
 */
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
                "KAKAO_REST_API_KEY=" + ApiIntegrationTest.KAKAO_CLIENT_ID,
                "KAKAO_CLIENT_SECRET=test-kakao-client-secret",
                "JWT_SECRET=" + ApiIntegrationTest.JWT_SECRET,
                // 사진 상한을 작게 둬서 작은 파일로 상한과 용량을 시험한다(photo/PhotoApiTest).
                "tripcanvas.photos.max-size=" + ApiIntegrationTest.PHOTO_MAX_SIZE,
                "tripcanvas.photos.trip-quota=" + ApiIntegrationTest.PHOTO_TRIP_QUOTA,
                // 한 사람이 가진 여행 수를 작게 둬서 막히는 것을 시험한다(trip/TripLimitTest).
                "tripcanvas.trips.max-per-owner=" + ApiIntegrationTest.TRIPS_PER_OWNER,
                // 주기 작업이 테스트 중간에 끼어들지 않게 한다. 테스트가 직접 부른다(photo/PhotoCleanupTest).
                "tripcanvas.photos.cleanup-interval=1d",
                // 호출 제한을 작게 둬서 막히고 풀리는 것을 시험한다(limit/RateLimitApiTest). 1초에 한 번씩 풀린다.
                // 사람마다의 제한은 테스트마다 참여자가 달라 섞이지 않는다.
                "tripcanvas.rate-limit.places.person.capacity=" + ApiIntegrationTest.PLACES_PER_PERSON,
                "tripcanvas.rate-limit.places.person.refill-per-minute=60",
                // 테스트는 모두 같은 주소(127.0.0.1)로 부른다. 주소 제한은 다른 테스트가 걸리지 않게 넉넉히 둔다.
                "tripcanvas.rate-limit.routes.address.capacity=10000",
                "tripcanvas.rate-limit.preview.address.capacity=10000",
                "tripcanvas.rate-limit.invite.address.capacity=" + ApiIntegrationTest.INVITES_PER_ADDRESS,
                // AI 장소 뽑기(결정 0081). 주소는 FakeClaudeConfiguration이 가짜 서버로 바꾼다. 실제 Anthropic을 부르지 않는다.
                "tripcanvas.place-extract.api-key=" + ApiIntegrationTest.CLAUDE_API_KEY,
                "tripcanvas.place-extract.daily-limit=100000",
                "tripcanvas.rate-limit.place-extract.person.capacity=" + ApiIntegrationTest.EXTRACTS_PER_PERSON,
                "tripcanvas.rate-limit.place-extract.address.capacity=10000",
        })
@AutoConfigureMockMvc
// 테스트는 지표 내보내기를 꺼 두는데, /actuator/prometheus를 확인하려고 켠다.
@AutoConfigureMetrics
@Import({TestcontainersConfiguration.class, FakeKakaoConfiguration.class, FakeSitesConfiguration.class,
        FakeClaudeConfiguration.class, TestTrips.class})
public @interface ApiIntegrationTest {

    String KAKAO_CLIENT_ID = "test-kakao-client-id";

    /** 32바이트를 넘는 테스트 키. */
    String JWT_SECRET = "test-jwt-secret-for-integration-tests-0123456789";

    /** 사진 한 장의 상한. 운영은 5MB다. */
    String PHOTO_MAX_SIZE = "64KB";

    /** 여행 하나의 사진 용량. 운영은 500MB다. */
    String PHOTO_TRIP_QUOTA = "150KB";

    /** 한 사람이 가질 수 있는 여행 수. 운영은 50개다. */
    int TRIPS_PER_OWNER = 5;

    /** 한 사람이 한꺼번에 부르는 장소 API 횟수. 운영은 8,000번이다. */
    int PLACES_PER_PERSON = 60;

    /** 한 주소가 한꺼번에 부르는 초대 API 횟수. 운영은 120번이다. */
    int INVITES_PER_ADDRESS = 500;

    /** 가짜 Anthropic 서버가 받는 키. */
    String CLAUDE_API_KEY = "test-claude-api-key";

    /** 한 사람이 한꺼번에 부르는 AI 장소 뽑기 횟수. 운영은 10번이다. */
    int EXTRACTS_PER_PERSON = 3;
}
