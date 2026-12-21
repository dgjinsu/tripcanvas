package com.tripcanvas.api.photo;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.tripcanvas.api.ApiIntegrationTest;
import com.tripcanvas.api.TestTrips;
import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.invite.InviteRole;
import com.tripcanvas.api.trip.TripRepository;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.util.unit.DataSize;

/**
 * 저장소 전체의 사진 상한(결정 0053).
 *
 * <p>모든 테스트가 DB 하나를 나눠 쓰므로 상한을 "지금 쓰는 양 + 여유"로 잡은 서비스를 따로 만든다.
 */
@ApiIntegrationTest
class PhotoTotalQuotaTest {

    private static final int KB = 1024;

    @Autowired
    TestTrips trips;

    @Autowired
    JdbcClient jdbc;

    @Autowired
    PhotoStorage storage;

    @Autowired
    PhotoRepository photos;

    @Autowired
    TripRepository tripRepository;

    @Autowired
    TransactionTemplate transaction;

    @Autowired
    PhotoProperties properties;

    @Autowired
    PhotoCleanup cleanup;

    @Test
    @DisplayName("전체 상한을 넘으면 여행에 자리가 있어도 PHOTO_STORAGE_FULL이다. 딱 맞으면 받는다")
    void rejectsOverTotal() throws Exception {
        PhotoService service = serviceWithRoom(50 * KB);
        upload(service, trips.newMember(InviteRole.EDIT), 30 * KB);
        TestTrips.Member other = trips.newMember(InviteRole.EDIT);

        assertFull(service, other, 20 * KB + 1);
        upload(service, other, 20 * KB);
        assertFull(service, other, KB);
    }

    @Test
    @DisplayName("여행의 상한에 먼저 걸리면 PHOTO_QUOTA_EXCEEDED다")
    void tripQuotaFirst() throws Exception {
        PhotoService service = serviceWithRoom(120 * KB);
        TestTrips.Member member = trips.newMember(InviteRole.EDIT);
        upload(service, member, 60 * KB);
        upload(service, member, 60 * KB);

        assertThatThrownBy(() -> upload(service, member, 60 * KB)).isInstanceOfSatisfying(ApiException.class,
                e -> assertThat(e.code()).isEqualTo(ErrorCode.PHOTO_QUOTA_EXCEEDED));
    }

    @Test
    @DisplayName("서로 다른 여행에 동시에 올려도 전체 상한을 넘지 않고, 거절한 사진의 파일은 남지 않는다")
    void holdsUnderConcurrency() throws Exception {
        int people = 8;
        long before = used();
        // 파일을 모두 넣은 뒤 한꺼번에 행을 넣게 한다. 저장소에 넣기 전의 확인은 모두 통과한다.
        CyclicBarrier allStored = new CyclicBarrier(people);
        PhotoService service = service(new WrappedStorage(storage) {
            @Override
            public void put(String key, Path file, String contentType) {
                super.put(key, file, contentType);
                try {
                    allStored.await();
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            }
        }, 100 * KB);
        List<TestTrips.Member> members = new ArrayList<>();
        for (int i = 0; i < people; i++) {
            members.add(trips.newMember(InviteRole.EDIT));
        }

        int created = 0;
        ExecutorService pool = Executors.newFixedThreadPool(people);
        try {
            List<Future<Boolean>> results = new ArrayList<>();
            for (TestTrips.Member member : members) {
                results.add(pool.submit(() -> {
                    try {
                        upload(service, member, 30 * KB);
                        return true;
                    } catch (ApiException e) {
                        assertThat(e.code()).isEqualTo(ErrorCode.PHOTO_STORAGE_FULL);
                        return false;
                    }
                }));
            }
            for (Future<Boolean> result : results) {
                created += result.get() ? 1 : 0;
            }
        } finally {
            pool.shutdownNow();
        }

        assertThat(created).isEqualTo(3);
        assertThat(used() - before).isEqualTo(3 * 30 * KB);
        int files = 0;
        for (TestTrips.Member member : members) {
            files += storage.deleteTrip(member.tripId());
        }
        assertThat(files).isEqualTo(3);
    }

    @Test
    @DisplayName("여행을 지워도 파일을 지울 때까지는 자리가 나지 않는다. 파일을 지우면 다시 올릴 수 있다")
    void deletedTripCountsUntilCleaned() throws Exception {
        jdbc.sql("delete from trip_photo_cleanup").update();
        PhotoService service = serviceWithRoom(50 * KB);
        TestTrips.Member first = trips.newMember(InviteRole.EDIT);
        upload(service, first, 50 * KB);
        TestTrips.Member second = trips.newMember(InviteRole.EDIT);

        transaction.executeWithoutResult(status -> {
            cleanup.schedule(first.tripId());
            tripRepository.deleteTrip(first.tripId());
        });
        assertFull(service, second, 50 * KB);

        jdbc.sql("update trip_photo_cleanup set run_after = now() - interval '1 second'").update();
        cleanup.run();
        upload(service, second, 50 * KB);
    }

    @Test
    @DisplayName("여행을 지우는 순간에 겹쳐 들어온 사진도 지울 크기에 들어간다")
    void deleteWaitsForOverlappingUpload() throws Exception {
        TestTrips.Member member = trips.newMember(InviteRole.EDIT);
        ExecutorService pool = Executors.newSingleThreadExecutor();
        try {
            Future<?> deleting = transaction.execute(status -> {
                // 올리기의 마지막 트랜잭션처럼 여행 행을 잠그고 사진 행을 넣는다. 커밋하기 전에 지우기가 시작된다.
                jdbc.sql("select id from trip where id = ? for update").param(member.tripId()).query(UUID.class)
                        .single();
                photos.saveAndFlush(new Photo(member.tripId(), member.participantId(),
                        PhotoStorage.tripPrefix(member.tripId()) + "overlap.jpg", "image/jpeg", KB));
                Future<?> started = pool.submit(() -> transaction.executeWithoutResult(inner -> {
                    cleanup.schedule(member.tripId());
                    tripRepository.deleteTrip(member.tripId());
                }));
                assertThatThrownBy(() -> started.get(500, TimeUnit.MILLISECONDS))
                        .isInstanceOf(TimeoutException.class);
                return started;
            });
            deleting.get();
        } finally {
            pool.shutdownNow();
        }

        assertThat(jdbc.sql("select size_bytes from trip_photo_cleanup where trip_id = ?").param(member.tripId())
                .query(Long.class).single()).isEqualTo(KB);
    }

    private PhotoService serviceWithRoom(long room) {
        return service(storage, room);
    }

    private PhotoService service(PhotoStorage with, long room) {
        PhotoProperties p = properties;
        return new PhotoService(with, photos, tripRepository, jdbc, transaction, new PhotoProperties(p.endpoint(),
                p.region(), p.bucket(), p.accessKeyId(), p.secretAccessKey(), p.maxSize(), p.tripQuota(),
                DataSize.ofBytes(used() + room), p.timeout(), p.cleanupDelay(), p.cleanupInterval()));
    }

    /** 지금 저장소 전체 상한에 세는 크기. */
    private long used() {
        return jdbc.sql("""
                        select ((select coalesce(sum(size_bytes), 0) from photo)
                              + (select coalesce(sum(size_bytes), 0) from trip_photo_cleanup))::bigint
                        """).query(Long.class).single();
    }

    private static void upload(PhotoService service, TestTrips.Member member, int size) throws IOException {
        byte[] bytes = new byte[size];
        new Random().nextBytes(bytes);
        bytes[0] = (byte) 0xFF;
        bytes[1] = (byte) 0xD8;
        bytes[2] = (byte) 0xFF;
        service.upload(member.tripId(), member.participantId(), new ByteArrayInputStream(bytes));
    }

    private static void assertFull(PhotoService service, TestTrips.Member member, int size) {
        assertThatThrownBy(() -> upload(service, member, size)).isInstanceOfSatisfying(ApiException.class, e -> {
            assertThat(e.code()).isEqualTo(ErrorCode.PHOTO_STORAGE_FULL);
            assertThat(e.code().status().value()).isEqualTo(409);
        });
    }
}
