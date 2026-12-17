package com.tripcanvas.api.photo;

import java.io.FilterInputStream;
import java.io.IOException;
import java.net.URI;
import java.nio.file.Path;
import java.util.UUID;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.ResponseInputStream;
import software.amazon.awssdk.core.checksums.RequestChecksumCalculation;
import software.amazon.awssdk.core.checksums.ResponseChecksumValidation;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.http.apache.ApacheHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.BucketAlreadyOwnedByYouException;
import software.amazon.awssdk.services.s3.model.GetObjectResponse;
import software.amazon.awssdk.services.s3.model.NoSuchBucketException;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;
import software.amazon.awssdk.services.s3.model.S3Exception;
import software.amazon.awssdk.services.s3.model.S3Object;

/**
 * S3 호환 저장소(RustFS, MinIO, Cloudflare R2)에 사진을 둔다(결정 0034).
 *
 * <ul>
 *   <li>버킷 이름을 경로에 넣는다({@code forcePathStyle}). 호스트 이름에 버킷을 붙이면 Docker 안의 {@code rustfs:9000}을 찾지 못한다.
 *   <li>체크섬은 꼭 필요할 때만 계산한다. AWS SDK의 새 기본값(CRC32 머리글)을 받지 않는 S3 호환 저장소가 있다.
 *   <li>버킷이 없으면 처음 쓸 때 만든다. 저장소가 늦게 떠도 API 서버는 뜬다.
 * </ul>
 */
class S3PhotoStorage implements PhotoStorage, AutoCloseable {

    private final S3Client s3;
    private final String bucket;
    private volatile boolean bucketReady;

    S3PhotoStorage(PhotoProperties properties) {
        this.bucket = properties.bucket();
        this.s3 = S3Client.builder()
                .endpointOverride(URI.create(properties.endpoint()))
                .region(Region.of(properties.region()))
                .credentialsProvider(StaticCredentialsProvider.create(
                        AwsBasicCredentials.create(properties.accessKeyId(), properties.secretAccessKey())))
                .forcePathStyle(true)
                .requestChecksumCalculation(RequestChecksumCalculation.WHEN_REQUIRED)
                .responseChecksumValidation(ResponseChecksumValidation.WHEN_REQUIRED)
                .httpClientBuilder(ApacheHttpClient.builder()
                        .connectionTimeout(properties.timeout())
                        .socketTimeout(properties.timeout()))
                .overrideConfiguration(config -> config.apiCallTimeout(properties.timeout().multipliedBy(2)))
                .build();
    }

    @Override
    public void put(String key, Path file, String contentType) {
        ensureBucket();
        try {
            // 파일이라 실패하면 SDK가 처음부터 다시 읽어 보낼 수 있다.
            s3.putObject(request -> request.bucket(bucket).key(key).contentType(contentType),
                    RequestBody.fromFile(file));
        } catch (SdkException e) {
            throw failed("넣기", e);
        }
    }

    @Override
    public StoredFile open(String key) {
        try {
            ResponseInputStream<GetObjectResponse> object = s3.getObject(request -> request.bucket(bucket).key(key));
            return new StoredFile(new ObjectContent(object), object.response().contentLength());
        } catch (NoSuchKeyException | NoSuchBucketException e) {
            return null;
        } catch (SdkException e) {
            throw failed("꺼내기", e);
        }
    }

    @Override
    public void delete(String key) {
        try {
            s3.deleteObject(request -> request.bucket(bucket).key(key));
        } catch (NoSuchKeyException | NoSuchBucketException e) {
            // 이미 없다.
        } catch (SdkException e) {
            throw failed("지우기", e);
        }
    }

    @Override
    public int deleteTrip(UUID tripId) {
        String prefix = PhotoStorage.tripPrefix(tripId);
        int deleted = 0;
        try {
            // 한 번에 1000개까지 준다. 다음 쪽은 SDK가 이어서 부른다.
            for (S3Object object : s3.listObjectsV2Paginator(request -> request.bucket(bucket).prefix(prefix))
                    .contents()) {
                // 한 요청으로 여러 개를 지우는 DeleteObjects는 체크섬 머리글이 필요해 저장소마다 다르다. 하나씩 지운다.
                delete(object.key());
                deleted++;
            }
        } catch (NoSuchBucketException e) {
            return 0;
        } catch (SdkException e) {
            throw failed("목록", e);
        }
        return deleted;
    }

    private void ensureBucket() {
        if (bucketReady) {
            return;
        }
        synchronized (this) {
            if (bucketReady) {
                return;
            }
            try {
                s3.headBucket(request -> request.bucket(bucket));
            } catch (NoSuchBucketException e) {
                createBucket();
            } catch (S3Exception e) {
                if (e.statusCode() != 404) {
                    throw failed("버킷 확인", e);
                }
                createBucket();
            } catch (SdkException e) {
                throw failed("버킷 확인", e);
            }
            bucketReady = true;
        }
    }

    private void createBucket() {
        try {
            s3.createBucket(request -> request.bucket(bucket));
        } catch (BucketAlreadyOwnedByYouException e) {
            // 다른 요청이 먼저 만들었다.
        } catch (SdkException e) {
            throw failed("버킷 만들기", e);
        }
    }

    /** 메시지에는 무엇을 하다 실패했는지와 예외 종류만 담는다. 저장소 응답 본문은 담지 않는다. */
    private static StorageException failed(String action, Exception e) {
        String status = e instanceof S3Exception s3e ? " " + s3e.statusCode() : "";
        return new StorageException("파일 저장소 " + action + " 실패: " + e.getClass().getSimpleName() + status, e);
    }

    @Override
    public void close() {
        s3.close();
    }

    /** 저장소에서 읽는 중인 파일. 읽기 실패를 {@link StorageException}으로 바꾼다. */
    private static final class ObjectContent extends FilterInputStream {

        private final ResponseInputStream<GetObjectResponse> object;
        private boolean finished;

        ObjectContent(ResponseInputStream<GetObjectResponse> object) {
            super(object);
            this.object = object;
        }

        @Override
        public int read() {
            try {
                int value = object.read();
                finished |= value == -1;
                return value;
            } catch (IOException | SdkException e) {
                throw failed("읽기", e);
            }
        }

        @Override
        public int read(byte[] buffer, int offset, int length) {
            try {
                int count = object.read(buffer, offset, length);
                finished |= count == -1;
                return count;
            } catch (IOException | SdkException e) {
                throw failed("읽기", e);
            }
        }

        /** 다 읽었으면 연결을 돌려준다. 도중에 그만두면 남은 바이트를 받지 않고 연결을 끊는다. */
        @Override
        public void close() throws IOException {
            if (finished) {
                object.close();
            } else {
                object.abort();
            }
        }
    }
}
