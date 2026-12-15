package com.tripcanvas.api.photo;

import static com.tripcanvas.api.TestSupport.kakaoLogin;
import static com.tripcanvas.api.TestSupport.newKakaoId;
import static com.tripcanvas.api.TestSupport.read;
import static com.tripcanvas.api.TestSupport.readUuid;
import static com.tripcanvas.api.TestSupport.verifiedClaims;
import static com.tripcanvas.api.TestSupport.xsrf;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.auth.KakaoAccount;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.trip.TripRepository;
import com.tripcanvas.api.trip.TripService;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.web.servlet.assertj.MockMvcTester;
import org.springframework.test.web.servlet.assertj.MvcTestResult;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 지운 여행의 사진 파일 정리(결정 0042). 저장소는 RustFS 컨테이너다.
 *
 * <p>주기 작업은 테스트에서 돌지 않는다. {@link PhotoCleanup#run}을 직접 부르고, 기다리는 시간은 {@link #makeDue}로 건너뛴다.
 */
@ApiIntegrationTest
class PhotoCleanupTest {

    @Autowired
    MockMvcTester mvc;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    PhotoStorage storage;

    @Autowired
    PhotoCleanup cleanup;

    @Autowired
    PhotoProperties properties;

    @Autowired
    PhotoRepository photos;

    @Autowired
    TripRepository trips;

    @Autowired
    TripService tripService;

    @Autowired
    TransactionTemplate transaction;

    private TestTrip trip;

    @BeforeEach
    void setUp() {
        // 앞 테스트가 남긴 할 일이 끼어들지 않게 한다. 이 테이블은 이 클래스와 여행 지우기 테스트만 쓴다.
        jdbc.sql("delete from trip_photo_cleanup").update();
        trip = newTrip();
    }

    @Test
    @DisplayName("여행을 지우면 그 여행의 파일만 사라지고 다른 여행의 파일은 남는다")
    void deletesOnlyThatTrip() {
        String first = upload(trip);
        String second = upload(trip);
        // 행 없이 남은 파일도 같은 접두사 아래라 함께 지운다.
        String orphan = PhotoStorage.tripPrefix(trip.id()) + "orphan.jpg";
        storage.put(orphan, jpeg(), "image/jpeg");
        TestTrip other = newTrip();
        String kept = upload(other);

        assertThat(delete(trip)).hasStatus(HttpStatus.NO_CONTENT);
        makeDue(trip);
        cleanup.run();

        assertThat(storage.get(first)).isNull();
        assertThat(storage.get(second)).isNull();
        assertThat(storage.get(orphan)).isNull();
        assertThat(storage.get(kept)).isNotNull();
        assertThat(pending(trip)).isFalse();
    }

    @Test
    @DisplayName("한 번에 받는 목록(1000개)보다 파일이 많아도 모두 지운다")
    void deletesMoreThanOnePage() {
        java.util.stream.IntStream.range(0, 1005).parallel().forEach(i ->
                storage.put(PhotoStorage.tripPrefix(trip.id()) + i + ".jpg", jpeg(), "image/jpeg"));

        assertThat(storage.deleteTrip(trip.id())).isEqualTo(1005);
        assertThat(storage.deleteTrip(trip.id())).isZero();
    }

    @Test
    @DisplayName("기다리는 시간이 지나기 전에는 파일을 지우지 않는다")
    void waitsForDelay() {
        String key = upload(trip);
        delete(trip);

        cleanup.run();

        assertThat(storage.get(key)).isNotNull();
        assertThat(pending(trip)).isTrue();
        long minutes = jdbc.sql("""
                        select (extract(epoch from run_after - deleted_at) / 60)::bigint
                          from trip_photo_cleanup where trip_id = ?
                        """).param(trip.id()).query(Long.class).single();
        assertThat(minutes).isEqualTo(properties.cleanupDelay().toMinutes());
    }

    @Test
    @DisplayName("저장소가 실패해도 여행은 지워진다. 할 일이 남아 다음에 다시 지우고, 그동안 다른 여행도 막지 않는다")
    void retriesAfterStorageFailure() {
        String key = upload(trip);
        assertThat(delete(trip)).hasStatus(HttpStatus.NO_CONTENT);
        assertThat(trips.existsById(trip.id())).isFalse();
        makeDue(trip);

        PhotoCleanup failing = new PhotoCleanup(new WrappedStorage(storage) {
            @Override
            public int deleteTrip(UUID tripId) {
                throw new StorageException("꺼졌다", null);
            }
        }, jdbc, properties);
        failing.run();

        assertThat(storage.get(key)).isNotNull();
        assertThat(pending(trip)).isTrue();

        // 실패한 여행은 뒤로 밀린다. 다른 여행은 바로 지워진다.
        TestTrip other = newTrip();
        String otherKey = upload(other);
        delete(other);
        makeDue(other);
        cleanup.run();
        assertThat(storage.get(otherKey)).isNull();
        assertThat(storage.get(key)).isNotNull();

        makeDue(trip);
        cleanup.run();
        assertThat(storage.get(key)).isNull();
        assertThat(pending(trip)).isFalse();
    }

    @Test
    @DisplayName("파일을 다 지우기 전에 서버가 꺼져도 할 일이 남아 나머지를 지운다")
    void resumesAfterCrash() {
        String first = upload(trip);
        String second = upload(trip);
        delete(trip);
        makeDue(trip);

        PhotoCleanup crashing = new PhotoCleanup(new WrappedStorage(storage) {
            @Override
            public int deleteTrip(UUID tripId) {
                storage.delete(first);
                throw new IllegalStateException("서버가 꺼졌다");
            }
        }, jdbc, properties);
        assertThatThrownBy(crashing::run).isInstanceOf(IllegalStateException.class);
        assertThat(pending(trip)).isTrue();

        cleanup.run();

        assertThat(storage.get(second)).isNull();
        assertThat(pending(trip)).isFalse();
    }

    @Test
    @DisplayName("여행 지우기가 되돌려지면 할 일도 없고 파일도 남는다")
    void rollbackKeepsFiles() {
        String key = upload(trip);

        transaction.executeWithoutResult(status -> {
            tripService.delete(new KakaoAccount(trip.owner(), "진수"), trip.id());
            assertThat(pending(trip)).isTrue();
            status.setRollbackOnly();
        });

        assertThat(trips.existsById(trip.id())).isTrue();
        assertThat(pending(trip)).isFalse();
        cleanup.run();
        assertThat(storage.get(key)).isNotNull();
    }

    @Test
    @DisplayName("여행 행이 있으면 할 일이 적혀 있어도 지우지 않는다")
    void neverDeletesLiveTrip() {
        String key = upload(trip);
        cleanup.schedule(trip.id());
        makeDue(trip);

        cleanup.run();

        assertThat(storage.get(key)).isNotNull();
    }

    @Test
    @DisplayName("올리는 사이 여행이 지워지면 404이고, 되돌리지 못한 파일도 정리할 때 지워진다")
    void uploadOverlapsDelete() {
        String[] late = new String[1];
        PhotoService overlapping = new PhotoService(new WrappedStorage(storage) {
            @Override
            public void put(String key, byte[] bytes, String contentType) {
                // 올리기가 여행을 확인한 뒤, 파일이 들어가기 전에 여행이 지워진다.
                assertThat(PhotoCleanupTest.this.delete(trip)).hasStatus(HttpStatus.NO_CONTENT);
                super.put(key, bytes, contentType);
                late[0] = key;
            }

            @Override
            public void delete(String key) {
                throw new StorageException("꺼졌다", null);
            }
        }, photos, trips, jdbc, transaction, properties);

        assertThatThrownBy(() -> overlapping.upload(trip.id(), trip.ownerId(), jpeg()))
                .isInstanceOfSatisfying(ApiException.class,
                        e -> assertThat(e.code()).isEqualTo(ErrorCode.NOT_FOUND));
        assertThat(storage.get(late[0])).isNotNull();

        makeDue(trip);
        cleanup.run();

        assertThat(storage.get(late[0])).isNull();
        assertThat(pending(trip)).isFalse();
    }

    private record TestTrip(UUID id, long owner, UUID ownerId, String token) {
    }

    private TestTrip newTrip() {
        long owner = newKakaoId();
        MvcTestResult created = mvc.post().uri("/api/trips")
                .with(kakaoLogin(owner, "진수"))
                .with(xsrf())
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"title": "지울 여행", "startDate": "2027-03-14", "endDate": "2027-03-16", "region": "부산"}
                        """)
                .exchange();
        assertThat(created).hasStatus(HttpStatus.CREATED);
        String token = read(created, "$.participantToken");
        return new TestTrip(readUuid(created, "$.trip.id"), owner,
                UUID.fromString(verifiedClaims(token).getSubject()), token);
    }

    /** 사진을 올리고 저장소 안의 이름을 준다. */
    private String upload(TestTrip to) {
        MvcTestResult uploaded = mvc.post().uri("/api/trips/" + to.id() + "/photos")
                .header("Authorization", "Bearer " + to.token())
                .contentType("image/jpeg")
                .content(jpeg())
                .exchange();
        assertThat(uploaded).hasStatus(HttpStatus.CREATED);
        String key = jdbc.sql("select object_key from photo where id = ?").param(readUuid(uploaded, "$.id"))
                .query(String.class).single();
        assertThat(storage.get(key)).isNotNull();
        return key;
    }

    private MvcTestResult delete(TestTrip target) {
        return mvc.delete().uri("/api/trips/{id}", target.id()).with(kakaoLogin(target.owner(), "진수")).with(xsrf())
                .exchange();
    }

    /** 기다리는 시간이 지난 것으로 만든다. */
    private void makeDue(TestTrip target) {
        jdbc.sql("update trip_photo_cleanup set run_after = now() - interval '1 second' where trip_id = ?")
                .param(target.id()).update();
    }

    private boolean pending(TestTrip target) {
        return jdbc.sql("select count(*) from trip_photo_cleanup where trip_id = ?").param(target.id())
                .query(Long.class).single() == 1;
    }

    private static byte[] jpeg() {
        byte[] bytes = new byte[1024];
        new java.util.Random().nextBytes(bytes);
        bytes[0] = (byte) 0xFF;
        bytes[1] = (byte) 0xD8;
        bytes[2] = (byte) 0xFF;
        return bytes;
    }

    /** 실제 저장소에 넘기되 일부만 바꿔 실패를 흉내 낸다. */
    private static class WrappedStorage implements PhotoStorage {

        private final PhotoStorage real;

        WrappedStorage(PhotoStorage real) {
            this.real = real;
        }

        @Override
        public void put(String key, byte[] bytes, String contentType) {
            real.put(key, bytes, contentType);
        }

        @Override
        public byte[] get(String key) {
            return real.get(key);
        }

        @Override
        public void delete(String key) {
            real.delete(key);
        }

        @Override
        public int deleteTrip(UUID tripId) {
            return real.deleteTrip(tripId);
        }
    }
}
