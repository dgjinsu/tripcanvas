plugins {
    java
    id("org.springframework.boot") version "4.2.0"
    id("io.spring.dependency-management") version "1.1.7"
}

group = "com.tripcanvas"
version = "0.0.1-SNAPSHOT"
description = "TripCanvas API server"

java {
    toolchain {
        languageVersion = JavaLanguageVersion.of(21)
    }
}

repositories {
    mavenCentral()
}

dependencies {
    implementation("org.springframework.boot:spring-boot-starter-actuator")
    implementation("org.springframework.boot:spring-boot-starter-data-jpa")
    implementation("org.springframework.boot:spring-boot-starter-flyway")
    implementation("org.springframework.boot:spring-boot-starter-oauth2-client")
    implementation("org.springframework.boot:spring-boot-starter-oauth2-resource-server")
    implementation("org.springframework.boot:spring-boot-starter-validation")
    implementation("org.springframework.boot:spring-boot-starter-webmvc")
    implementation("org.flywaydb:flyway-database-postgresql")
    // 링크 미리보기(F-11). 연결할 주소를 직접 확인하려고 DNS 해석기를 바꿔 끼운다.
    implementation("org.apache.httpcomponents.client5:httpclient5")
    // 링크 미리보기(F-11). 받은 HTML에서 Open Graph를 읽는다.
    implementation("org.jsoup:jsoup:1.23.2")
    // 붙여 넣은 글에서 장소 이름 뽑기(결정 0081). Anthropic Messages API를 서버에서만 부른다.
    implementation("com.anthropic:anthropic-java:3.19.0")
    // 사진 올리기(#21). S3 호환 저장소(개발·운영은 RustFS)에 사진을 넣고 꺼낸다(결정 0034).
    implementation(platform("software.amazon.awssdk:bom:2.61.0"))
    implementation("software.amazon.awssdk:s3") {
        // 동기 클라이언트만 쓴다. 비동기용 Netty는 뺀다.
        exclude(group = "software.amazon.awssdk", module = "netty-nio-client")
    }
    implementation("software.amazon.awssdk:apache-client")
    runtimeOnly("org.postgresql:postgresql")
    // 운영 모니터링(결정 0030). Prometheus가 /actuator/prometheus에서 지표를 긁어 간다.
    runtimeOnly("io.micrometer:micrometer-registry-prometheus")
    testImplementation("org.springframework.boot:spring-boot-starter-actuator-test")
    testImplementation("org.springframework.boot:spring-boot-starter-data-jpa-test")
    testImplementation("org.springframework.boot:spring-boot-starter-flyway-test")
    testImplementation("org.springframework.boot:spring-boot-starter-security-test")
    testImplementation("org.springframework.boot:spring-boot-starter-validation-test")
    testImplementation("org.springframework.boot:spring-boot-starter-webmvc-test")
    testImplementation("org.springframework.boot:spring-boot-testcontainers")
    testImplementation("org.testcontainers:testcontainers-junit-jupiter")
    testImplementation("org.testcontainers:testcontainers-postgresql")
    // 실시간 서버로 가는 알림(LISTEN/NOTIFY)을 테스트에서 받는다(결정 0036).
    testImplementation("org.postgresql:postgresql")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

tasks.withType<JavaCompile> {
    options.encoding = "UTF-8"
}

tasks.withType<Test> {
    useJUnitPlatform()
    testLogging {
        events("failed")
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
    }
}
