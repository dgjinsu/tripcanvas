# api/ — API 서버

Spring Boot 4.2 + JPA, Java 21, Gradle Kotlin DSL. 패키지는 `com.tripcanvas.api`다. 서버 구성과 데이터 모델은 `docs/architecture.md`에 있다.

## 명령

모두 `api/`에서 돌린다. Windows PowerShell에서는 `./gradlew` 대신 `.\gradlew.bat`을 쓴다.

| 하는 일 | 명령 |
| --- | --- |
| 빌드와 테스트 | `./gradlew build` |
| 테스트만 | `./gradlew test` |
| 서버 띄우기 (http://localhost:8080) | `./gradlew bootRun` |
| 헬스 체크 | `curl localhost:8080/actuator/health` |

- 테스트는 Testcontainers로 PostgreSQL 컨테이너를 띄운다. Docker가 켜져 있어야 한다.
- `bootRun` 전에 DB를 띄운다. 방법은 `infra/README.md`에 있다.

## 환경 변수

- 루트 `.env`를 `spring.config.import`로 읽는다(`application.yml`). 실행 위치 `api/` 기준 `../.env`다.
- 같은 이름의 OS 환경 변수가 있으면 그 값이 이긴다. Docker와 CI는 환경 변수로 넘긴다.
- `.env`는 properties 형식으로 읽힌다. 값에 따옴표를 쓰지 않는다.
- 새 설정은 `application.yml`에 `${변수_이름}`으로 받는다. 변수는 루트 `.env.example`의 알맞은 구역에 함께 넣는다.
- 아직 쓰지 않는 변수: `JWT_SECRET`(카카오 로그인 #5, 초대 #7), `KAKAO_REST_API_KEY`·`KAKAO_CLIENT_SECRET`(#5, 장소 검색).

## 규칙

- **API 서버는 Yjs 문서를 읽거나 고치지 않는다.** 핀, 동선, 투표, 확정을 받는 API를 만들지 않는다. 루트 `CLAUDE.md`의 첫 규칙이다.
- **`yjs_document` 테이블은 실시간 서버만 읽고 쓴다.** 스키마만 여기 Flyway가 맡는다. 이 테이블의 엔티티나 리포지토리를 만들지 않는다.
- **카카오 REST 키는 서버에만 둔다.** 응답, 로그, 에러 메시지에 키를 담지 않는다.
- **링크 미리보기(F-11)는 내부망 주소를 막는다.** 리다이렉트 뒤의 주소도 다시 확인하고, 테스트를 꼭 쓴다(`docs/architecture.md`의 '링크 미리보기').

## DB

- 스키마는 Flyway만 바꾼다. `src/main/resources/db/migration/`에 `V{번호}__{설명}.sql`을 새로 만든다.
- 이미 `main`에 들어간 마이그레이션 파일은 고치지 않는다. 고칠 일이 있으면 다음 번호 파일을 만든다.
- `ddl-auto`는 `validate`다. 엔티티가 테이블과 다르면 서버가 뜨지 않는다.
- id는 UUID v7이고 Hibernate가 만든다(`@UuidGenerator(style = VERSION_7)`).
- 여행과 만든 사람은 서로를 가리킨다. 여행을 저장하고, 참여자를 저장한 뒤, `trip.setCreatedBy(...)`로 채운다.
- 참여자를 같은 사람으로 알아보는 방법(#9)은 정해지지 않았다. 정해지면 마이그레이션을 새로 만든다.

## 코드 구조

- 기능별 패키지로 나눈다: `trip`, `participant`, `invite`. 나중에 `auth`, `place`, `preview`가 붙는다.
- 엔티티는 기본 생성자를 `protected`로 두고, 바꿀 수 있는 필드에만 setter를 둔다.
- 테스트는 `@SpringBootTest` + `@Import(TestcontainersConfiguration.class)`로 실제 PostgreSQL에서 돌린다. 이미지는 `infra/docker-compose.yml`과 같은 `postgres:18-alpine`이다.
