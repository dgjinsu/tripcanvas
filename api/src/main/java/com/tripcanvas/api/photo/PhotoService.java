package com.tripcanvas.api.photo;

import com.tripcanvas.api.error.ApiException;
import com.tripcanvas.api.error.ErrorCode;
import com.tripcanvas.api.photo.PhotoDtos.UploadedPhoto;
import com.tripcanvas.api.photo.PhotoStorage.StorageException;
import com.tripcanvas.api.trip.TripRepository;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 사진을 저장소에 넣고 꺼낸다(결정 0034). 권한은 컨트롤러가 먼저 본다.
 *
 * <p>여행의 용량 상한은 한 트랜잭션에서 여행 행을 잠그고 합을 다시 세어 지킨다. 같은 여행에 동시에 올려도 넘지 않는다.
 * 파일을 먼저 넣고 행을 넣는다. 행을 넣지 못하면 넣은 파일을 지운다.
 */
@Service
class PhotoService {

    private static final Logger log = LoggerFactory.getLogger(PhotoService.class);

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

    UploadedPhoto upload(UUID tripId, UUID participantId, byte[] bytes) {
        if (bytes.length == 0) {
            throw new ApiException(ErrorCode.VALIDATION, "사진이 비었다.");
        }
        if (bytes.length > maxSize()) {
            throw tooLarge();
        }
        PhotoType type = PhotoType.detect(bytes);
        if (type == null) {
            throw new ApiException(ErrorCode.UNSUPPORTED_PHOTO, "JPEG, PNG, WebP 사진만 올릴 수 있다.");
        }
        if (!trips.existsById(tripId)) {
            throw tripNotFound();
        }
        long quota = properties.tripQuota().toBytes();
        // 저장소에 넣기 전에 한 번 본다. 넘을 사진을 저장소에 올렸다 지우지 않게 한다.
        if (photos.totalSize(tripId) + bytes.length > quota) {
            throw quotaExceeded();
        }

        String key = PhotoStorage.tripPrefix(tripId) + UUID.randomUUID() + "." + type.extension;
        try {
            storage.put(key, bytes, type.contentType);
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
                if (used + bytes.length > quota) {
                    throw quotaExceeded();
                }
                Photo photo = photos.save(new Photo(tripId, participantId, key, type.contentType, bytes.length));
                return new UploadedPhoto(photo.getId(), photoUrl(tripId, photo.getId()), bytes.length,
                        used + bytes.length, quota);
            });
        } catch (RuntimeException e) {
            deleteQuietly(key);
            throw e;
        }
    }

    /** 사진 파일과 형식. 이 여행의 사진이 아니면 404다. */
    StoredPhoto load(UUID tripId, UUID photoId) {
        Photo photo = photos.findByIdAndTripId(photoId, tripId)
                .orElseThrow(() -> new ApiException(ErrorCode.NOT_FOUND, "사진이 없다."));
        byte[] bytes;
        try {
            bytes = storage.get(photo.getObjectKey());
        } catch (StorageException e) {
            throw unavailable(e);
        }
        if (bytes == null) {
            log.warn("사진 행은 있는데 파일이 없다: {}", photo.getId());
            throw new ApiException(ErrorCode.NOT_FOUND, "사진이 없다.");
        }
        return new StoredPhoto(bytes, photo.getContentType());
    }

    static String photoUrl(UUID tripId, UUID photoId) {
        return "/api/trips/" + tripId + "/photos/" + photoId;
    }

    record StoredPhoto(byte[] bytes, String contentType) {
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

    private static ApiException unavailable(StorageException e) {
        log.warn(e.getMessage());
        return new ApiException(ErrorCode.STORAGE_UNAVAILABLE, "파일 저장소에 닿지 못했다.");
    }

    private void deleteQuietly(String key) {
        try {
            storage.delete(key);
        } catch (StorageException e) {
            log.warn("넣고 쓰지 못한 사진 파일을 지우지 못했다: {}", e.getMessage());
        }
    }
}
