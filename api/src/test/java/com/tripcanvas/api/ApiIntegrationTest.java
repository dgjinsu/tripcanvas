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
 *
 * <p>웹 푸시의 푸시 서비스는 {@link FakePushConfiguration}이 흉내 낸다. VAPID 키는 RFC 8291 부록 A의 보내는 쪽 키다.
 */
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
                "KAKAO_REST_API_KEY=" + ApiIntegrationTest.KAKAO_CLIENT_ID,
                "KAKAO_CLIENT_SECRET=test-kakao-client-secret",
                "KAKAO_ADMIN_KEY=" + ApiIntegrationTest.KAKAO_ADMIN_KEY,
                "JWT_SECRET=" + ApiIntegrationTest.JWT_SECRET,
                "VAPID_PUBLIC_KEY=" + ApiIntegrationTest.VAPID_PUBLIC_KEY,
                "VAPID_PRIVATE_KEY=" + ApiIntegrationTest.VAPID_PRIVATE_KEY,
                "VAPID_SUBJECT=" + ApiIntegrationTest.VAPID_SUBJECT,
                // 가짜 푸시 서비스(FakePushServer)는 같은 컴퓨터의 http 서버다.
                "tripcanvas.push.endpoint-hosts=127.0.0.1,localhost",
                "tripcanvas.push.require-https=false",
                // 사진 상한을 작게 둬서 작은 파일로 상한과 용량을 시험한다(photo/PhotoApiTest).
                "tripcanvas.photos.max-size=" + ApiIntegrationTest.PHOTO_MAX_SIZE,
                "tripcanvas.photos.trip-quota=" + ApiIntegrationTest.PHOTO_TRIP_QUOTA,
                // 한 사람이 가진 여행 수를 작게 둬서 막히는 것을 시험한다(trip/TripLimitTest).
                "tripcanvas.trips.max-per-owner=" + ApiIntegrationTest.TRIPS_PER_OWNER,
                // 주기 작업이 테스트 중간에 끼어들지 않게 한다. 테스트가 직접 부른다(photo/PhotoCleanupTest, account/AccountApiTest).
                "tripcanvas.photos.cleanup-interval=1d",
                "tripcanvas.kakao.unlink.retry-interval=1d",
                // 호출 제한을 작게 둬서 막히고 풀리는 것을 시험한다(limit/RateLimitApiTest). 1초에 한 번씩 풀린다.
                // 사람마다의 제한은 테스트마다 참여자가 달라 섞이지 않는다.
                "tripcanvas.rate-limit.places.person.capacity=" + ApiIntegrationTest.PLACES_PER_PERSON,
                "tripcanvas.rate-limit.places.person.refill-per-minute=60",
                // 테스트는 모두 같은 주소(127.0.0.1)로 부른다. 주소 제한은 다른 테스트가 걸리지 않게 넉넉히 둔다.
                "tripcanvas.rate-limit.routes.address.capacity=10000",
                "tripcanvas.rate-limit.world-places.address.capacity=10000",
                "tripcanvas.rate-limit.world-korean-search.address.capacity=10000",
                "tripcanvas.rate-limit.world-place-details.address.capacity=10000",
                // 한국어 검색(결정 0096)의 서버 전체 간격을 줄여 테스트가 기다리지 않게 한다. 1초 간격은 NominatimClientTest가 본다.
                "tripcanvas.nominatim.min-interval=10ms",
                // 해외 가까운 역(결정 0106)의 서버 전체 간격도 줄인다. 0.5초 간격과 503은 WorldStationClientTest가 본다.
                "tripcanvas.world-station.min-interval=10ms",
                "tripcanvas.rate-limit.world-station.address.capacity=10000",
                "tripcanvas.rate-limit.preview.address.capacity=10000",
                "tripcanvas.rate-limit.exchange-rates.address.capacity=10000",
                "tripcanvas.rate-limit.invite.address.capacity=" + ApiIntegrationTest.INVITES_PER_ADDRESS,
                "tripcanvas.rate-limit.push.address.capacity=10000",
        })
@AutoConfigureMockMvc
// 테스트는 지표 내보내기를 꺼 두는데, /actuator/prometheus를 확인하려고 켠다.
@AutoConfigureMetrics
@Import({TestcontainersConfiguration.class, FakeKakaoConfiguration.class, FakeSitesConfiguration.class,
        FakePushConfiguration.class, TestTrips.class})
public @interface ApiIntegrationTest {

    String KAKAO_CLIENT_ID = "test-kakao-client-id";

    /** 카카오 연결 끊기(결정 0089)의 어드민 키. */
    String KAKAO_ADMIN_KEY = "test-kakao-admin-key";

    /** 32바이트를 넘는 테스트 키. */
    String JWT_SECRET = "test-jwt-secret-for-integration-tests-0123456789";

    /** VAPID 공개 키. RFC 8291 부록 A의 보내는 쪽(as) 공개 키다. */
    String VAPID_PUBLIC_KEY =
            "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";

    /** VAPID 비밀 키. RFC 8291 부록 A의 보내는 쪽(as) 비밀 키다. */
    String VAPID_PRIVATE_KEY = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw";

    /** VAPID 서명의 {@code sub}. */
    String VAPID_SUBJECT = "https://tripcanvas.test";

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
}
