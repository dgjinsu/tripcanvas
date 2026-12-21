package com.tripcanvas.api.photo;

import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.photo.PhotoDtos.UploadedPhoto;
import com.tripcanvas.api.photo.PhotoStorage.StorageException;
import com.tripcanvas.api.photo.PhotoStorage.StoredFile;
import com.tripcanvas.api.trip.TripRepository;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.CacheControl;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 사진을 저장소에 넣고 꺼낸다(결정 0034). 권한은 컨트롤러가 먼저 본다.
 *
 * <p>사진을 통째로 메모리에 올리지 않는다(결정 0053). 올릴 때는 본문을 임시 파일로 받고 그 파일을 저장소로 보낸다.
 * 크기와 형식을 다 확인한 뒤에야 저장소를 부르고, 저장소가 실패하면 SDK가 파일을 처음부터 다시 읽는다. 볼 때는 저장소에서 읽는 대로 내준다.
 *
 * <p>용량 상한은 둘이다. 여행의 상한은 한 트랜잭션에서 여행 행을 잠그고 합을 다시 세어 지킨다.
 * 저장소 전체의 상한은 이어서 모든 올리기를 한 줄로 세우고 합을 다시 세어 지킨다. 동시에 올려도 넘지 않는다.
 * 파일을 먼저 넣고 행을 넣는다. 행을 넣지 못하면 넣은 파일을 지운다.
 */
@Service
public class PhotoService {

    private static final Logger log = LoggerFactory.getLogger(PhotoService.class);

    /** 올리는 동안만 있는 임시 파일의 앞 이름. */
    static final String TEMP_PREFIX = "tripcanvas-photo-";

    private static final int BUFFER_BYTES = 16 * 1024;

    private final PhotoStorage storage;
    private final PhotoRepository photos;
    private final TripRepository trips;
    private final JdbcClient jdbc;
    private final TransactionTemplate transaction;
    private final PhotoProperties properties;

    PhotoService(PhotoStorage storage, PhotoRepository photos, TripRepository trips, JdbcClient jdbc,
            TransactionTemplate transaction, PhotoProperties properties) {
        this.storage = storage;
        this.photos = photos;
        this.trips = trips;
        this.jdbc = jdbc;
        this.transaction = transaction;
        this.properties = properties;
    }

    long maxSize() {
        return properties.maxSize().toBytes();
    }

    /** 본문을 끝까지 읽어 사진으로 넣는다. 본문은 부른 쪽이 닫는다. */
    UploadedPhoto upload(UUID tripId, UUID participantId, InputStream body) throws IOException {
        Path file = Files.createTempFile(TEMP_PREFIX, ".tmp");
        try {
            return store(tripId, participantId, file, receive(body, file));
        } finally {
            deleteQuietly(file);
        }
    }

    /** 본문을 임시 파일에 적고 크기를 준다. {@code Content-Length}가 없거나 틀려도 상한을 넘으면 그만 읽는다. */
    private long receive(InputStream body, Path file) throws IOException {
        long max = maxSize();
        long size = 0;
        try (OutputStream out = Files.newOutputStream(file)) {
            byte[] buffer = new byte[BUFFER_BYTES];
            for (int count = body.read(buffer); count != -1; count = body.read(buffer)) {
                size += count;
                if (size > max) {
                    throw tooLarge();
                }
                out.write(buffer, 0, count);
            }
        }
        return size;
    }

    private UploadedPhoto store(UUID tripId, UUID participantId, Path file, long size) throws IOException {
        if (size == 0) {
            throw new ApiException(ErrorCode.VALIDATION, "사진이 비었다.");
        }
        PhotoType type = PhotoType.detect(header(file));
        if (type == null) {
            throw new ApiException(ErrorCode.UNSUPPORTED_PHOTO, "JPEG, PNG, WebP 사진만 올릴 수 있다.");
        }
        if (!trips.existsById(tripId)) {
            throw tripNotFound();
        }
        long quota = properties.tripQuota().toBytes();
        // 저장소에 넣기 전에 한 번 본다. 넘을 사진을 저장소에 올렸다 지우지 않게 한다.
        if (photos.totalSize(tripId) + size > quota) {
            throw quotaExceeded();
        }
        requireStorageRoom(size);

        String key = PhotoStorage.tripPrefix(tripId) + UUID.randomUUID() + "." + type.extension;
        try {
            storage.put(key, file, type.contentType);
        } catch (StorageException e) {
            throw unavailable(e);
        }

        try {
            return transaction.execute(status -> {
                // 같은 여행의 올리기를 한 줄로 세운다. 합을 센 뒤 다른 요청이 끼어들지 못한다.
                // 파일을 넣는 사이 여행이 지워졌으면 404다. 아래에서 파일을 못 지워도 PhotoCleanup이 나중에 지운다(결정 0042).
                jdbc.sql("select id from trip where id = ? for update").param(tripId).query(UUID.class).optional()
                        .orElseThrow(PhotoService::tripNotFound);
                long used = photos.totalSize(tripId);
                if (used + size > quota) {
                    throw quotaExceeded();
                }
                // 여기서부터 커밋까지는 다른 여행의 올리기도 기다린다. 파일은 이미 넣었으므로 짧다.
                // 잠근 뒤에 새 문장으로 세어야 앞 올리기가 커밋한 행이 보인다.
                jdbc.sql("select pg_advisory_xact_lock(hashtextextended('photo-total', 0))")
                        .query((row, number) -> true).single();
                requireStorageRoom(size);
                Photo photo = photos.save(new Photo(tripId, participantId, key, type.contentType, size));
                return new UploadedPhoto(photo.getId(), photoUrl(tripId, photo.getId()), size, used + size, quota);
            });
        } catch (RuntimeException e) {
            deleteQuietly(key);
            throw e;
        }
    }

    /**
     * 저장소 전체 상한을 확인한다. 지운 여행의 파일은 {@link PhotoCleanup}이 지울 때까지 디스크에 있으므로 함께 센다.
     * 한 문장으로 읽는다. 여행을 지우는 순간에도 크기가 두 곳 중 한 곳에서만 세어진다.
     */
    private void requireStorageRoom(long size) {
        long used = jdbc.sql("""
                        select ((select coalesce(sum(size_bytes), 0) from photo)
                              + (select coalesce(sum(size_bytes), 0) from trip_photo_cleanup))::bigint
                        """).query(Long.class).single();
        long quota = properties.totalQuota().toBytes();
        if (used + size > quota) {
            log.warn("저장소 전체의 사진 상한에 닿아 올리기를 거절했다: {} / {}바이트", used, quota);
            throw new ApiException(ErrorCode.PHOTO_STORAGE_FULL, "서버의 사진 자리가 다 찼다.");
        }
    }

    /** 사진 파일과 형식. 쓰고 나서 닫는다. 이 여행의 사진이 아니면 404다. */
    StoredPhoto open(UUID tripId, UUID photoId) {
        Photo photo = photos.findByIdAndTripId(photoId, tripId)
                .orElseThrow(() -> new ApiException(ErrorCode.NOT_FOUND, "사진이 없다."));
        StoredFile file;
        try {
            file = storage.open(photo.getObjectKey());
        } catch (StorageException e) {
            throw unavailable(e);
        }
        if (file == null) {
            log.warn("사진 행은 있는데 파일이 없다: {}", photo.getId());
            throw new ApiException(ErrorCode.NOT_FOUND, "사진이 없다.");
        }
        return new StoredPhoto(file, photo.getContentType());
    }

    /**
     * 사진을 응답에 바로 쓴다. 저장소에서 읽는 대로 내준다(결정 0053). 권한은 부른 쪽이 먼저 본다.
     * 여행 사진 보기와 여행 기록의 공개 사진(결정 0082)이 함께 쓴다. 캐시 머리글만 다르다.
     *
     * <ul>
     *   <li>아직 아무것도 보내지 않았으면 머리글을 지우고 502를 준다. 캐시 머리글이 오류에 남지 않는다.
     *   <li>이미 보내기 시작했으면 오류 본문을 덧붙이지 않고 연결을 끊는다. 브라우저는 {@code Content-Length}보다 짧은 응답을 버린다.
     * </ul>
     */
    public void send(UUID tripId, UUID photoId, CacheControl cache, HttpServletResponse response) throws IOException {
        try (StoredPhoto photo = open(tripId, photoId)) {
            response.setContentType(photo.contentType());
            response.setContentLengthLong(photo.file().size());
            response.setHeader(HttpHeaders.CACHE_CONTROL, cache.getHeaderValue());
            response.setHeader(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.inline()
                    .filename(photoId + "." + PhotoType.fromContentType(photo.contentType()).extension)
                    .build().toString());
            // 주소를 직접 열어도 문서로 돌지 않게 한다. 형식은 올릴 때 바이트로 확인했다.
            response.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
            photo.file().content().transferTo(response.getOutputStream());
        } catch (StorageException e) {
            if (response.isCommitted()) {
                throw new IOException("사진을 내주다 저장소가 끊겼다.", e);
            }
            response.reset();
            throw unavailable(e);
        }
    }

    static String photoUrl(UUID tripId, UUID photoId) {
        return "/api/trips/" + tripId + "/photos/" + photoId;
    }

    record StoredPhoto(StoredFile file, String contentType) implements AutoCloseable {

        @Override
        public void close() throws IOException {
            file.close();
        }
    }

    ApiException tooLarge() {
        return new ApiException(ErrorCode.PHOTO_TOO_LARGE,
                "사진 한 장은 " + properties.maxSize().toMegabytes() + "MB까지다.");
    }

    private ApiException quotaExceeded() {
        return new ApiException(ErrorCode.PHOTO_QUOTA_EXCEEDED,
                "이 여행의 사진 용량(" + properties.tripQuota().toMegabytes() + "MB)을 넘는다.");
    }

    private static ApiException tripNotFound() {
        return new ApiException(ErrorCode.NOT_FOUND, "여행이 없다.");
    }

    static ApiException unavailable(StorageException e) {
        log.warn(e.getMessage());
        return new ApiException(ErrorCode.STORAGE_UNAVAILABLE, "파일 저장소에 닿지 못했다.");
    }

    private static byte[] header(Path file) throws IOException {
        try (InputStream in = Files.newInputStream(file)) {
            return in.readNBytes(PhotoType.HEADER_BYTES);
        }
    }

    private static void deleteQuietly(Path file) {
        try {
            Files.deleteIfExists(file);
        } catch (IOException e) {
            log.warn("사진을 받은 임시 파일을 지우지 못했다: {}", e.getClass().getSimpleName());
        }
    }

    private void deleteQuietly(String key) {
        try {
            storage.delete(key);
        } catch (StorageException e) {
            log.warn("넣고 쓰지 못한 사진 파일을 지우지 못했다: {}", e.getMessage());
        }
    }
}
