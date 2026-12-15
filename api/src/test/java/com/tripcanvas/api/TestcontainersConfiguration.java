package com.tripcanvas.api;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.context.annotation.Bean;
import org.springframework.test.context.DynamicPropertyRegistrar;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.utility.DockerImageName;

/**
 * 테스트마다 PostgreSQL과 사진 저장소(RustFS) 컨테이너를 띄운다. infra/docker-compose.yml과 같은 이미지를 쓴다.
 *
 * <p>사진 테스트는 실제 S3 호환 저장소에 올리고 꺼낸다. 접근 키는 이 테스트에서만 쓰는 값이다.
 */
@TestConfiguration(proxyBeanMethods = false)
public class TestcontainersConfiguration {

    public static final String S3_ACCESS_KEY = "test-photo-access";
    public static final String S3_SECRET_KEY = "test-photo-secret-0123456789";
    public static final String S3_BUCKET = "test-photos";

    @Bean
    @ServiceConnection
    PostgreSQLContainer postgresContainer() {
        return new PostgreSQLContainer(DockerImageName.parse("postgres:18-alpine"));
    }

    @Bean
    GenericContainer<?> photoStorageContainer() {
        return new GenericContainer<>(DockerImageName.parse("rustfs/rustfs:1.0.7"))
                .withEnv("RUSTFS_ACCESS_KEY", S3_ACCESS_KEY)
                .withEnv("RUSTFS_SECRET_KEY", S3_SECRET_KEY)
                .withEnv("RUSTFS_CONSOLE_ENABLE", "false")
                .withExposedPorts(9000)
                .waitingFor(Wait.forHttp("/health").forPort(9000).forStatusCode(200));
    }

    @Bean
    DynamicPropertyRegistrar photoStorageProperties(GenericContainer<?> photoStorageContainer) {
        return registry -> {
            registry.add("tripcanvas.photos.endpoint", () -> "http://" + photoStorageContainer.getHost() + ":"
                    + photoStorageContainer.getMappedPort(9000));
            registry.add("tripcanvas.photos.bucket", () -> S3_BUCKET);
            registry.add("tripcanvas.photos.access-key-id", () -> S3_ACCESS_KEY);
            registry.add("tripcanvas.photos.secret-access-key", () -> S3_SECRET_KEY);
        };
    }
}
