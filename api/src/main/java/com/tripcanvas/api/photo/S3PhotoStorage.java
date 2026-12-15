package com.tripcanvas.api.photo;

import java.net.URI;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.checksums.RequestChecksumCalculation;
import software.amazon.awssdk.core.checksums.ResponseChecksumValidation;
import software.amazon.awssdk.core.exception.SdkException;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.http.apache.ApacheHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.BucketAlreadyOwnedByYouException;
import software.amazon.awssdk.services.s3.model.NoSuchBucketException;
import software.amazon.awssdk.services.s3.model.NoSuchKeyException;
import software.amazon.awssdk.services.s3.model.S3Exception;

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
    public void put(String key, byte[] bytes, String contentType) {
        ensureBucket();
        try {
            s3.putObject(request -> request.bucket(bucket).key(key).contentType(contentType),
                    RequestBody.fromBytes(bytes));
        } catch (SdkException e) {
            throw failed("넣기", e);
        }
    }

    @Override
    public byte[] get(String key) {
        try {
            return s3.getObjectAsBytes(request -> request.bucket(bucket).key(key)).asByteArray();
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
    private static StorageException failed(String action, SdkException e) {
        String status = e instanceof S3Exception s3e ? " " + s3e.statusCode() : "";
        return new StorageException("파일 저장소 " + action + " 실패: " + e.getClass().getSimpleName() + status, e);
    }

    @Override
    public void close() {
        s3.close();
    }
}
