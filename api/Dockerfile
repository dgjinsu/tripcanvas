# API 서버 이미지. 운영 Compose(infra/compose.prod.yml)가 쓴다.
# 빌드: 저장소 루트에서 docker build -t tripcanvas-api api
# 테스트는 CI(api.yml)가 돌리므로 여기서는 jar만 만든다.

FROM eclipse-temurin:21-jdk-alpine AS build
WORKDIR /src
# 의존성 층을 먼저 만들어 소스만 바뀌면 다시 받지 않는다.
COPY gradlew settings.gradle.kts build.gradle.kts ./
COPY gradle gradle
RUN ./gradlew --no-daemon --console=plain dependencies > /dev/null
COPY src src
RUN ./gradlew --no-daemon --console=plain bootJar \
    && java -Djarmode=tools -jar build/libs/api-*.jar extract --layers --launcher --destination /layers

FROM eclipse-temurin:21-jre-alpine
WORKDIR /app
RUN addgroup -S app && adduser -S -G app -H app
# 자주 바뀌지 않는 층부터 쌓는다.
COPY --from=build /layers/dependencies/ ./
COPY --from=build /layers/spring-boot-loader/ ./
COPY --from=build /layers/snapshot-dependencies/ ./
COPY --from=build /layers/application/ ./
USER app
# 컨테이너 메모리 한도의 75%까지 힙으로 쓴다.
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75 -XX:+ExitOnOutOfMemoryError"
EXPOSE 8080
ENTRYPOINT ["java", "org.springframework.boot.loader.launch.JarLauncher"]
