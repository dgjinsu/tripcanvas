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
| 지표 | `curl localhost:8080/actuator/prometheus` |
| 이미지 빌드 | 저장소 루트에서 `docker build -t tripcanvas-api api` |

- 테스트는 Testcontainers로 PostgreSQL과 사진 저장소(RustFS) 컨테이너를 띄운다. Docker가 켜져 있어야 한다.
- `bootRun` 전에 DB와 사진 저장소를 띄운다. 방법은 `infra/README.md`에 있다.
- 카카오 로그인은 화면(http://localhost:5173)을 거쳐 확인한다. API 서버 주소로 직접 열면 카카오가 돌려보내는 주소가 맞지 않는다.

## 환경 변수

- 루트 `.env`를 `spring.config.import`로 읽는다(`application.yml`). 실행 위치 `api/` 기준 `../.env`다.
- 같은 이름의 OS 환경 변수가 있으면 그 값이 이긴다. Docker와 CI는 환경 변수로 넘긴다.
- `.env`는 properties 형식으로 읽힌다. 값에 따옴표를 쓰지 않는다.
- 새 설정은 `application.yml`에 `${변수_이름}`으로 받는다. 변수는 루트 `.env.example`의 알맞은 구역에 함께 넣는다.
- 아래 셋이 비어 있으면 서버가 뜨지 않는다. 테스트는 `ApiIntegrationTest`의 시험용 값을 쓴다.

| 변수 | 쓰는 곳 |
| --- | --- |
| `KAKAO_REST_API_KEY` | 카카오 로그인의 client id. 장소 검색(M3)에도 쓴다 |
| `KAKAO_CLIENT_SECRET` | 카카오 로그인의 client secret. `client_secret_post`로 보낸다 |
| `JWT_SECRET` | 참여자 토큰(HS256) 서명 키. 문자열의 UTF-8 바이트를 그대로 쓰고 32바이트 이상이다. 실시간 서버와 같은 값이다 |

- 사진 저장소 변수(`S3_*`)는 비어 있어도 서버가 뜬다. 그때 사진 API만 502 `STORAGE_UNAVAILABLE`이다.
- `KAKAO_ADMIN_KEY`(카카오 어드민 키)는 비어 있어도 서버가 뜬다. 그때 탈퇴의 카카오 연결 끊기만 건너뛴다. 아래 '계정과 탈퇴'에 있다.
- `PHOTON_URL`(해외 장소 검색)은 없으면 공개 서버 `https://photon.komoot.io`다. 빈 값이면 해외 검색만 502 `WORLD_SEARCH_UNAVAILABLE`이고 서버는 뜬다. 키가 없다.
- `EXCHANGE_RATE_URL`(가계부 환율)은 없으면 공개 서버 `https://api.frankfurter.dev`다. 빈 값이면 환율만 502 `EXCHANGE_RATE_UNAVAILABLE`이고 서버는 뜬다. 키가 없다.
- `NOMINATIM_URL`(한국어로 찾는 해외 장소 검색)은 없으면 공개 서버 `https://nominatim.openstreetmap.org`다. 빈 값이면 한국어 검색만 502 `WORLD_SEARCH_UNAVAILABLE`, 해외 장소의 영업시간만 502 `PLACE_DETAILS_UNAVAILABLE`이고 서버는 뜬다. 키가 없다. `NOMINATIM_EMAIL`은 공개 서버에 보내는 연락 메일이고 비워도 된다.
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`(웹 푸시 키)는 둘 다 비면 푸시만 꺼지고 서버는 뜬다. 뜰 때 로그에 꺼졌다고 한 번 남긴다. 아래 '웹 푸시'에 있다.
  - 하나만 있거나, base64url이 아니거나, 길이가 틀리거나, 곡선 밖의 점이거나, 공개 키가 비밀 키의 짝이 아니면 서버가 뜨지 않는다.
  - 저장소 루트에서 `node infra/vapid-keys.mjs`로 만든다. `VAPID_PUBLIC_KEY=…`와 `VAPID_PRIVATE_KEY=…` 두 줄을 `.env`에 붙인다.
  - `VAPID_SUBJECT`는 서명의 연락처(`mailto:`나 `https://`)다. 없으면 `PUBLIC_ORIGIN`을 쓴다. 다른 꼴이면 경고 로그만 남긴다.
- 카카오 개발자 콘솔의 Redirect URI에 `http://localhost:5173/login/oauth2/code/kakao`를 넣는다. 운영 주소 `https://{도메인}/login/oauth2/code/kakao`도 함께 넣는다.

## 운영 (Docker)

`api/Dockerfile`로 이미지를 만들고 `infra/compose.prod.yml`이 띄운다. 운영에서만 아래 값을 환경 변수로 준다. 코드와 `application.yml`은 개발과 같다.

| 변수 | 값 | 뜻 |
| --- | --- | --- |
| `SERVER_FORWARD_HEADERS_STRATEGY` | `framework` | Nginx가 넘긴 `X-Forwarded-*`로 https와 브라우저 주소를 알아본다. 로그인 Redirect URI가 공개 주소가 된다 |
| `SERVER_SERVLET_SESSION_COOKIE_SECURE` | `true` | `JSESSIONID`에 `Secure`를 붙인다 |
| `MANAGEMENT_SERVER_PORT` | `8081` | Actuator를 따로 뗀다. Nginx는 8080만 넘겨 바깥에서 닿지 않는다 |

- `/actuator/prometheus`는 로그인 없이 부른다(`SecurityConfig`). Prometheus가 내부망에서 긁는다([결정 0030](../docs/decisions/0030-monitoring-inside-server-only.md)).
- 테스트는 지표 내보내기를 꺼 두는데, `@ApiIntegrationTest`가 `@AutoConfigureMetrics`로 켠다.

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
- 같은 여행에 지금 있는 참여자끼리 색은 겹치지 않는다(`participant (trip_id, color) where removed_at is null` 부분 유니크 인덱스, V12). 색이 6개라 지금 있는 참여자는 6명까지다([결정 0091](../docs/decisions/0091-color-only-while-in-trip-and-participants-notice.md)).
  - 인원과 색을 셀 때 내보낸 사람과 나간 사람을 빼는 메서드(`…RemovedAtIsNull`)를 쓴다. 다 세면 빈자리가 있어도 막힌다.
- 다른 기기로 다시 들어오면 새 행을 만들지 않고 고른 참여자의 토큰을 준다([결정 0009](../docs/decisions/0009-guest-rejoin-by-picking-name.md)).
- 참여자의 권한은 `participant.role`이다(V16, [결정 0103](../docs/decisions/0103-participant-role-stored-raise-only.md)). 편집 링크로 들어온 적이 있으면 `EDIT`이다. 토큰의 권한과 따로다.
  - 올리기만 한다. `ParticipantRepository.raiseToEdit`이 SQL 한 문장으로 올린다. 엔티티의 `role`은 `updatable = false`라 다른 고치기가 옛 값을 다시 쓰지 않는다.
  - 열의 기본값은 `EDIT`이다. 이 열을 모르는 시드와 실시간 서버 시험이 그대로 돈다. 참여자를 만드는 코드는 늘 값을 넘긴다.
- 참여자를 내보내면 행을 지우지 않고 `participant.removed_at`을 채운다([결정 0036](../docs/decisions/0036-invite-settings-remove-and-delete.md)). 그 색은 새 참여자가 고를 수 있다(결정 0091).
  - 참여자가 스스로 나가도(`TripService.leave`) 같다. 만든 사람은 나가지 못한다(403)([결정 0085](../docs/decisions/0085-leave-trip-same-as-remove.md)).
  - 내보내기와 나가기는 같은 트랜잭션에서 그 사람의 웹 푸시 구독을 지운다(`PushSubscriptions.deleteAllOf`, 결정 0092). 참여자 행은 남지만 구독은 남기지 않는다.
  - 내 여행 목록과 초대 화면의 참여자에서는 뺀다. 여행 화면의 참여자 목록에는 `removed: true`로 남긴다.
  - 내보낸 참여자는 이름을 골라 다시 들어오지 못한다(404).
- 여행을 지우면 `trip` 행 하나만 지운다. 참여자, 초대, 여행 요약, Yjs 저장본, 웹 푸시 구독은 DB의 `on delete cascade`가 지운다.
  - 사진 파일은 DB 밖에 있다. 아래 '지운 여행의 사진 정리'가 나중에 지운다.
  - `yjs_document.trip_id`는 문서 이름에서 꺼낸 생성 열이다(V4). API 서버는 이 열도 읽거나 쓰지 않는다.
- 여행의 나라는 `trip.country`다(V10). ISO 3166-1 alpha-2이고 `KR`이 국내 여행이다. 받을 수 있는 코드는 `Countries.isKnown`이 JDK의 나라 목록으로 본다([결정 0088](../docs/decisions/0088-trip-country-and-osm-pins.md)).
- 여행 설정에서 고른 시간대는 `trip.time_zone`이다(V15). 고르지 않았으면 null이다. 받을 수 있는 이름은 `TimeZones.isKnown`이 JDK의 시간대 목록으로 본다. 고칠 때 빼면 그대로 두고, 나라가 바뀌면 지운다(`Trip.update`). 그 나라의 시간대인지는 화면이 본다([결정 0095](../docs/decisions/0095-trip-time-zone-from-country.md)).
- 만든 사람이 보관한 시각은 `trip.archived_at`이다(V17). 보관하지 않았으면 null이다. 응답(`TripResponse`, `MyTrip`)에는 보관했을 때만 `archivedAt`을 싣는다(`@JsonInclude(NON_NULL)`). 다시 보관하면 처음 시각을 둔다(`Trip.archive`). 보관한 여행도 고치고, 여행 수 상한에 센다([결정 0108](../docs/decisions/0108-trip-archive-folds-list-stays-editable.md)).
- 한 사람이 가진 여행은 50개까지다(`tripcanvas.trips.max-per-owner`, [결정 0053](../docs/decisions/0053-photo-streaming-and-total-limits.md)). 넘으면 409 `TRIP_LIMIT_EXCEEDED`다. `TripService.create`가 카카오 회원번호로 advisory lock을 잡고 센다.
- advisory lock의 키는 `hashtextextended('이름', 0)`으로 만든다. 지금 쓰는 이름은 `photo-total`과 `trip-owner:{카카오 회원번호}`다. `trip-owner`는 여행 만들기와 탈퇴가 함께 잡는다.
- `trip_summary`는 실시간 서버가 쓴다. API 서버의 `TripSummary`는 읽기 전용(`@Immutable`)이고 저장 메서드를 두지 않는다.

## 로그인과 권한

[결정 0014](../docs/decisions/0014-session-cookie-and-participant-jwt.md)를 `auth/SecurityConfig`가 옮긴다. 필터 체인이 셋이고, 요청 경로로 고른다.

| 체인 | 경로 | 인증 | CSRF |
| --- | --- | --- | --- |
| 나가기 | `POST /api/trips/{id}/leave` | 참여자 토큰. 마지막 DB 확인만 다르다. 나간 사람의 행도 받는다 | 없음 |
| 참여자 토큰 | `GET /api/trips/{id}`, `PUT /api/trips/{id}`, `GET /api/trips/{id}/participants`, `GET /api/places/search`, `GET /api/places/address`, `GET /api/places/nearest-station`, `GET /api/places/travel-time`, `GET /api/places/world/search`, `GET /api/places/world/address`, `GET /api/exchange-rates/{currency}`, `POST /api/trips/{id}/candidates/preview`, `POST /api/trips/{id}/photos`, `GET /api/trips/{id}/photos/{photoId}`, `GET /api/places/world/korean-search`, `GET /api/places/world/details`, `PUT /api/trips/{id}/push-subscription`, `POST /api/trips/{id}/comment-notifications`, `GET /api/places/world/nearest-station` | `Authorization: Bearer` JWT. 세션을 보지 않는다. 서명을 확인한 뒤 DB에서 그 참여자가 여행에 있는지 본다 | 없음 |
| 세션 | 나머지 모두 | 카카오 로그인 세션(`JSESSIONID`) | `XSRF-TOKEN` 쿠키 + `X-XSRF-TOKEN` 헤더. `/api/invites/**`는 뺀다 |

- 참여자 토큰으로 부르는 API를 더하면 `SecurityConfig.PARTICIPANT_REQUESTS`에도 더한다. 빠뜨리면 세션 체인으로 가서 401이 난다.
- 여행에서 나가기(`SecurityConfig.LEAVE_REQUEST`, [결정 0085](../docs/decisions/0085-leave-trip-same-as-remove.md))는 체인이 따로다. 확인기(`ParticipantTokenConfig.leaveTokenDecoder`)가 나간 사람의 행도 받아서, 이미 나간 토큰으로 다시 불러도 204다. 이 확인기는 빈으로 두지 않는다. `JwtDecoder`를 타입으로 받는 곳이 있다.
- 참여자 토큰은 서명, `iss`, `exp`, 모양이 맞으면 마지막으로 DB를 본다(`ParticipantTokenConfig`, 결정 0036). `sub`와 `trip`이 맞고 내보내지 않은 참여자 행이 없으면 401이다. 내보낸 사람과 지운 여행의 토큰이 여기서 막힌다.
- 초대 링크 새로 만들기·닫기, 참여자 내보내기, 여행 지우기는 만든 사람의 세션으로만 부른다. `DELETE`도 CSRF 헤더가 있어야 한다.
- 내보내기, 나가기, 권한 올리기, 여행 지우기, 탈퇴는 같은 트랜잭션에서 `RealtimeAccessNotifier`로 PostgreSQL `NOTIFY tripcanvas_access`를 보낸다. payload는 `{여행 id}:{참여자 id}`(내보내기, 나가기, 권한 올리기)나 `{여행 id}`(지우기, 탈퇴)다. 권한 올리기는 `raiseToEdit`이 행을 바꿨을 때만 보낸다(결정 0103). 이미 나간 사람이 다시 부르면 보내지 않는다. 실시간 서버가 이것을 받아 빠진 사람의 연결을 닫고 남은 화면에 참여자 목록을 다시 받게 한다. 채널과 payload를 바꾸면 `realtime/`도 같이 고친다.
- 참여자 토큰 체인은 세션을 건드리지 않는다. 브라우저는 토큰 요청에도 세션 쿠키를 싣는다. 그래서 이 체인의 세션 고정 보호(`sessionFixation().none()`)를 끈 채로 둔다. 켜면 토큰 요청마다 세션 ID가 바뀌어 만든 사람의 로그인이 풀린다.
- 컨트롤러는 세션이면 `@AuthenticationPrincipal OAuth2User`를 `KakaoAccount.from(...)`으로, 토큰이면 `@AuthenticationPrincipal Jwt`를 `ParticipantToken.from(...)`으로 읽는다.
- 장소 API는 편집과 보기 권한 모두 부른다. 토큰의 여행은 보지 않는다(결정 0016).
- 후보 미리보기, 여행 고치기, 사진 올리기는 토큰의 여행이 경로의 여행과 같고 편집 권한이어야 한다. 아니면 403이다.
- 사진 보기는 토큰의 여행이 경로의 여행과 같으면 보기 권한도 된다.
- 이 기기 알림 켜고 끄기는 토큰의 여행이 경로의 여행과 같으면 보기 권한도 된다. 댓글 알림 부탁은 편집 권한이어야 한다(결정 0092).
- 웹 푸시 공개 키(`GET /api/push/key`)는 세션 체인에서 `permitAll`이다. 설정 값을 그대로 주므로 `@RateLimited`를 붙이지 않는다.
- 여행 기록의 공개 요청(`GET /api/recaps/**`)은 세션 체인에서 `permitAll`이다. 세션을 만들지 않는다. 기록 링크 켜고 끄기(`/api/trips/{id}/recap`)는 만든 사람의 세션이다.
- 카카오 로그인 주소가 카카오가 아니면 서버가 뜨지 않는다(`KakaoLoginAddressCheck`, [결정 0052](../docs/decisions/0052-owner-e2e-fake-kakao-login.md)). `server.address`가 loopback일 때만 같은 컴퓨터의 가짜 카카오를 받아 준다. 브라우저 E2E가 쓴다.
- "내 여행"은 `trip.created_by` 참여자의 `kakao_account_id`가 내 카카오 회원번호인 여행이다.
- 모든 요청이 `XSRF-TOKEN` 쿠키를 심는다(`CsrfCookieFilter`). 로그인하지 않은 `GET /api/me`의 401에도 실린다.

## 계정과 탈퇴 (`account`)

[결정 0089](../docs/decisions/0089-account-delete-owned-trips-then-unlink.md)를 옮긴다. 사람 테이블은 없다.

- `DELETE /api/me`는 세션과 CSRF로 부른다. `AccountService.withdraw`가 한 트랜잭션에서 `TripService.deleteAllOwned`로 내가 만든 여행을 모두 지우고, `TermsConsents.delete`로 약관 동의 줄을 지우고, `KakaoUnlink.schedule`로 연결 끊기를 `kakao_unlink`에 적는다.
- `deleteAllOwned`는 여행마다 여행 지우기와 같은 세 가지(실시간 알림, 사진 정리 적기, `trip` 행 지우기)를 한다. 여행 지우기를 고치면 이것도 같이 본다.
- **카카오는 커밋한 뒤 트랜잭션 밖에서 부른다.** 컨트롤러가 세션을 끝낸 다음 `KakaoUnlink.tryNow`를 부른다. 트랜잭션 콜백(`afterCommit`)에서 부르지 않는다. 그 안의 DB 쓰기가 커밋되지 않을 수 있다.
- 끊으면 줄을 지운다. 실패하면 `attempts`를 올리고 `retry-interval` 뒤로 미룬다. `@Scheduled run()`이 다시 한다.
- 카카오가 `-101`(이 앱에 연결되지 않은 사용자)로 답하면 이미 끊은 것으로 보고 줄을 지운다.
- **어드민 키는 모든 권한을 가진 키다.** 응답, 로그, 오류 메시지에 담지 않는다. 카카오 회원번호와 카카오 응답 본문도 로그에 남기지 않는다.
- 어드민 키가 없으면 줄을 적지 않고 경고 로그만 남긴다. 탈퇴는 된다.
- 탈퇴에는 `@RateLimited`를 붙이지 않는다. 카카오를 부르지만, 한 번 부르면 세션이 끝나 다시 부르려면 카카오로 다시 로그인해야 한다.
- 할 일 테이블(`kakao_unlink`)은 엔티티 없이 SQL로 다룬다.

### 약관 동의

[결정 0093](../docs/decisions/0093-kakao-login-terms-consent-and-welcome.md)을 옮긴다.

- 지금 판은 `LegalVersions`의 `TERMS`, `PRIVACY`다. 시행일 꼴(`2026-12-21`)이다. **바꾸면 `web/src/legal/siteInfo.ts`의 `TERMS_VERSION`, `PRIVACY_VERSION`도 같이 바꾼다.** 화면 시험이 견준다.
- 동의는 `terms_consent`에 사람마다 한 줄이다. `TermsConsents`가 엔티티 없이 SQL로 다룬다. 새 판에 동의하면 같은 줄을 고친다.
- `GET /api/me`와 `POST /api/me/consent`는 `AccountController`에 있다. 응답은 `AccountDtos.MeResponse`다. 받은 판이 지금 판과 다르면 적지 않고 409 `CONSENT_OUTDATED`다.
- **`OAuth2User`를 받는 컨트롤러 메서드는 동의 전에 막힌다.** `ConsentRequiredInterceptor`가 지금 판에 동의하지 않은 사람에게 403 `CONSENT_REQUIRED`를 던진다. 새 세션 API도 저절로 막힌다.
- 동의 전에도 불러야 하는 메서드에만 `@AllowedBeforeConsent`를 붙인다. 지금은 `GET /api/me`, `POST /api/me/consent`, `DELETE /api/me`, `GET /api/trips` 넷이다. 늘리면 결정 0093과 `docs/architecture.md`도 고친다.
- `OAuth2User`를 받지 않는 요청(초대, 기록 보기, 참여자 토큰 API)은 세션이 실려 와도 막지 않는다.

설정은 `application.yml`의 `tripcanvas.kakao.unlink`다.

| 설정 | 기본값 | 뜻 |
| --- | --- | --- |
| `base-url` | `https://kapi.kakao.com` | 카카오 사용자 API 주소. 테스트는 가짜 서버로 바꾼다 |
| `admin-key` | `${KAKAO_ADMIN_KEY:}` | `Authorization: KakaoAK {키}`. 카카오 콘솔 [앱 > 앱 키]의 Admin 키다. 비면 끊기를 건너뛴다 |
| `timeout` | `3s` | 연결과 응답을 기다리는 시간. 넘으면 실패로 보고 나중에 다시 한다 |
| `retry-interval` | `10m` | 끊지 못한 일을 다시 하는 주기 |

## 장소 검색 (`place`)

[결정 0007](../docs/decisions/0007-kakao-place-store-id-only.md)과 [결정 0016](../docs/decisions/0016-pin-fields-presence-and-places-api.md)을 옮긴다.

- **카카오 응답을 캐시하거나 저장하지 않는다.** 요청마다 카카오를 부른다. 서버에 잠깐 들고 있는 것도 약관 위반이다.
- **카카오 응답 본문과 REST 키를 로그와 오류 메시지에 담지 않는다.** `RestClientResponseException`의 메시지에는 응답 본문이 들어 있다. 로그에는 상태 코드나 예외 종류만 남긴다.
- 검색은 `GET /v2/local/search/keyword.json`을 `size=15`, `sort=accuracy`로 부른다. 중심 좌표를 받으면 `x`, `y`를 더 보낸다. `radius`는 보내지 않는다. 반경 밖의 장소가 빠진다([결정 0040](../docs/decisions/0040-nearby-search-region-in-pin-query.md)). 주소 찾기는 `GET /v2/local/geo/coord2address.json?x={경도}&y={위도}`다.
- 가까운 역은 `GET /v2/local/search/category.json`을 `category_group_code=SW8`, `radius=5000`, `sort=distance`, `size=1`로 부른다. 걷는 시간은 `WalkingTime`의 식이다([결정 0023](../docs/decisions/0023-nearest-station-radius-and-walk-time.md)).
- 검색어는 URI 변수로 넘겨 값을 모두 인코딩한다. 검색어의 `&`, `+`, `=`가 다른 파라미터로 새지 않는다. 좌표는 지수 표기 없이 보낸다.
- 빈 문자열은 `null`로 바꾼다. 좌표가 숫자가 아니거나 장소 id가 없으면 약속과 다른 응답으로 보고 502다.

설정은 `application.yml`의 `tripcanvas.kakao.local`이다. 이동 시간도 이 값을 쓴다.

| 설정 | 기본값 | 뜻 |
| --- | --- | --- |
| `base-url` | `https://dapi.kakao.com` | 카카오 로컬 API 주소. 테스트는 가짜 서버로 바꾼다 |
| `timeout` | `3s` | 연결과 응답을 기다리는 시간. 넘으면 502 `KAKAO_UNAVAILABLE`이다 |
| `rest-api-key` | `${KAKAO_REST_API_KEY}` | `Authorization: KakaoAK {키}`. 카카오 로그인의 client id와 같은 키다 |

## 해외 장소 검색 (`place`)

[결정 0087](../docs/decisions/0087-overseas-maplibre-openfreemap-photon.md)을 옮긴다. `WorldPlaceController`가 `GET /api/places/world/search`와 `/world/address`를 받고 `PhotonClient`가 Photon을 부른다.

- 검색은 `GET /api?q={검색어}&limit=15&lang=en`이다. 가까운 곳을 먼저 받으려면 `lat`, `lon`, `zoom`을 더 보낸다. 주소 찾기는 `GET /reverse?lat&lon&lang=en&limit=1`이다.
- **Photon 응답을 저장하지 않는다.** 로그에는 상태 코드나 예외 종류만 남긴다. 검색어와 응답 본문을 남기지 않는다.
- 요청에 `User-Agent: tripcanvas-trip-planner`를 붙인다. 공개 서버가 누가 부르는지 알 수 있게 한다.
- 응답의 모양은 `PhotonClient` 밖으로 내보내지 않는다. OSM id(`osm_type`·`osm_id`)나 좌표가 없는 결과는 버린다. 이름이 없으면 거리 이름을 쓴다.
- OSM 태그를 한국어 카테고리로 옮기는 표는 `OsmCategories`다.
- 주소가 비어 있으면(`PHOTON_URL=`) 부르지 않고 502 `WORLD_SEARCH_UNAVAILABLE`이다. 서버는 뜬다.
- 호출 제한 묶음은 `WORLD_PLACES`(`world-places`)다. 공개 서버의 공정 사용 때문에 카카오보다 훨씬 작다.

| 설정 | 기본값 | 뜻 |
| --- | --- | --- |
| `tripcanvas.photon.base-url` | `${PHOTON_URL:https://photon.komoot.io}` | Photon 주소. 비우면 해외 검색을 끈다. 테스트는 가짜 카카오 서버로 바꾼다 |
| `tripcanvas.photon.timeout` | `3s` | 연결과 응답을 기다리는 시간. 넘으면 502 `WORLD_SEARCH_UNAVAILABLE`이다 |

### 한국어 검색 (Nominatim)

[결정 0096](../docs/decisions/0096-korean-overseas-search-nominatim.md)을 옮긴다. `WorldPlaceController`가 `GET /api/places/world/korean-search`를 받고 `NominatimClient`가 Nominatim을 부른다.

- 검색어에 한글이 없으면 400이다. 한글이 아닌 검색어는 `/world/search`(Photon)가 맡는다. 한 요청에서 한글이면 Nominatim으로 보내지 않는다. 이 결정 전의 화면이 칠 때마다 `/world/search`를 부른다.
- 검색은 `GET /search?q&format=jsonv2&limit=15&accept-language=ko&addressdetails=1`이다. 가까운 자리가 있으면 `viewbox`(가운데에서 `180 / 2^zoom`도씩)를 더한다. `email`은 정했을 때만 보낸다. `User-Agent`는 Photon과 같다.
- **공개 서버 정책: 서버 전체에서 1초에 한 번까지다.** `NominatimClient`가 부르기 전에 꼭 `CallSpacing.reserve()`로 차례를 받는다. 새 메서드를 더해도 같다. 차례가 `max-wait`보다 늦으면 부르지 않고 503 `WORLD_SEARCH_BUSY`다.
- 차례는 메모리로 센다. API 서버를 여럿 띄우면 정책을 넘는다.
- 같은 검색은 `cache-ttl` 동안 메모리의 결과로 답한다. 키는 다듬은 검색어(공백, NFC, 소문자)와 `viewbox`다. 옮긴 결과만 두고 응답 본문, 부른 사람, 여행은 두지 않는다. 실패는 두지 않는다. 캐시 확인은 차례를 받기 전에 한다.
- 응답은 JSON 배열이다. 좌표와 `osm_id`는 숫자나 글로 온다. `osm_type`이 `node`·`way`·`relation`이 아니거나 좌표가 없는 결과는 버린다. 주소는 `address`의 거리와 번지, 동네, 도시, 주, 나라를 잇는다.
- 실패는 Photon과 같이 502 `WORLD_SEARCH_UNAVAILABLE`이다. 로그에는 상태 코드나 예외 종류만 남긴다. 검색어와 응답 본문을 남기지 않는다.
- 호출 제한 묶음은 `WORLD_KOREAN_SEARCH`(`world-korean-search`)다. 서버 전체 간격과 따로, 한 사람이 다 쓰지 못하게 한다.

| 설정 | 기본값 | 뜻 |
| --- | --- | --- |
| `tripcanvas.nominatim.base-url` | `${NOMINATIM_URL:https://nominatim.openstreetmap.org}` | Nominatim 주소. 비우면 한국어 검색을 끈다. 테스트는 가짜 카카오 서버로 바꾼다 |
| `tripcanvas.nominatim.email` | `${NOMINATIM_EMAIL:}` | 공개 서버에 보내는 연락 메일. 비면 보내지 않는다 |
| `tripcanvas.nominatim.timeout` | `5s` | 연결과 응답을 기다리는 시간. 넘으면 502 `WORLD_SEARCH_UNAVAILABLE`이다 |
| `tripcanvas.nominatim.min-interval` | `1s` | 서버 전체에서 부르는 최소 간격. 직접 띄운 서버면 줄여도 된다 |
| `tripcanvas.nominatim.max-wait` | `4s` | 차례를 기다리는 가장 긴 시간. 넘으면 503 `WORLD_SEARCH_BUSY`다 |
| `tripcanvas.nominatim.cache-size` | `1000` | 기억하는 검색 수 |
| `tripcanvas.nominatim.cache-ttl` | `1d` | 검색 결과를 기억하는 시간 |

### 해외 장소의 영업시간 (Nominatim `/lookup`)

[결정 0105](../docs/decisions/0105-osm-place-details-nominatim-lookup.md)를 옮긴다. `OsmPlaceDetailsController`가 `GET /api/places/world/details?osm=…`을 받고, `OsmPlaceDetails`가 기억한 값을 주거나 `NominatimClient.extraTags`로 OSM 태그를 받는다.

- `/lookup?osm_ids=N1,W2&format=jsonv2&extratags=1&addressdetails=0`을 부른다. 한 번에 50곳(`NominatimClient.LOOKUP_MAX_IDS`)까지다. `/details`는 정책이 금지해서 부르지 않는다.
- **한국어 검색과 같은 차례(`CallSpacing`)를 받는다.** 서버 전체에서 1초에 한 번이다. 차례가 `max-wait`보다 늦으면 503 `PLACE_DETAILS_BUSY`다. 주소, 메일, 시간 제한, `User-Agent`도 `tripcanvas.nominatim`의 값을 쓴다.
- OSM id는 `node/123`, `way/123`, `relation/123` 꼴만 받는다(`NominatimClient.shortOsmId`). 같은 id는 하나로 묻는다. 1~50곳이 아니면 400이다.
- 옮기는 태그는 `opening_hours`, `phone`(없으면 `contact:phone`), `website`(없으면 `contact:website`)다. 웹사이트는 http(s)만 주고 스킴이 없으면 `https://`를 붙인다. 255자를 넘는 값은 버린다(`OsmPlaceDetails.fromTags`).
- 받은 값은 OSM id마다 `cache-ttl` 동안 메모리에 둔다. 없는 장소도 빈 값으로 둔다. 실패는 두지 않는다. 캐시 확인은 차례를 받기 전에 한다.
- 실패는 502 `PLACE_DETAILS_UNAVAILABLE`이다. 로그에는 상태 코드나 예외 종류만 남긴다. OSM id와 응답 본문을 남기지 않는다.
- 호출 제한 묶음은 `WORLD_PLACE_DETAILS`(`world-place-details`)다.

| 설정 | 기본값 | 뜻 |
| --- | --- | --- |
| `tripcanvas.osm-details.cache-size` | `5000` | 기억하는 장소 수 |
| `tripcanvas.osm-details.cache-ttl` | `1d` | 장소의 태그를 기억하는 시간 |

### 해외 가까운 역 (Photon)

[결정 0106](../docs/decisions/0106-overseas-nearest-station-photon-railway.md)을 옮긴다. `WorldStationController`가 `GET /api/places/world/nearest-station`을 받고 `WorldStationClient`가 Photon의 `/reverse`를 부른다. 응답은 국내의 가까운 역(`NearestStationResponse`)과 같다.

- 요청은 `GET /reverse?lat&lon&radius=5&limit=5&lang=en&osm_tag=railway:station&osm_tag=railway:halt`다. 좌표는 소수 넷째 자리로 반올림해 보낸다. Photon 주소는 `tripcanvas.photon.base-url`을 같이 쓴다. 새 환경 변수는 없다.
- 받은 결과 가운데 태그가 위 둘이고, 이름과 좌표가 있고, 반경 5km 안인 것 중 직선 거리가 가장 짧은 하나를 고른다. Photon의 순서를 믿지 않는다. `public_transport=station`은 버스 터미널도 써서 넣지 않는다.
- 거리는 요청 좌표(반올림 전)에서 역까지 하버사인으로 셈한다. 걷는 시간은 `WalkingTime`이다.
- **공개 서버를 아껴 쓴다.** 부르기 전에 꼭 `CallSpacing.reserve()`로 서버 전체 차례를 받는다. 차례가 `max-wait`보다 늦으면 부르지 않고 503 `WORLD_STATION_BUSY`다.
- 같은 자리(반올림한 좌표)는 `cache-ttl` 동안 메모리의 결과로 답한다. 고른 역의 이름과 좌표, 또는 "역 없음"만 둔다. 실패는 두지 않는다. 캐시 확인은 차례를 받기 전에 한다.
- 실패, 시간 초과, `features`가 없는 응답, Photon 주소가 빈 것은 모두 502 `WORLD_SEARCH_UNAVAILABLE`이다. 로그에는 상태 코드나 예외 종류만 남긴다. 좌표와 응답 본문을 남기지 않는다.
- 호출 제한 묶음은 `WORLD_STATION`(`world-station`)이다. 해외 장소 검색과 따로 센다.

| 설정 | 기본값 | 뜻 |
| --- | --- | --- |
| `tripcanvas.world-station.timeout` | `3s` | 연결과 응답을 기다리는 시간. 넘으면 502 `WORLD_SEARCH_UNAVAILABLE`이다 |
| `tripcanvas.world-station.min-interval` | `500ms` | 서버 전체에서 부르는 최소 간격 |
| `tripcanvas.world-station.max-wait` | `3s` | 차례를 기다리는 가장 긴 시간. 넘으면 503 `WORLD_STATION_BUSY`다 |
| `tripcanvas.world-station.cache-size` | `2000` | 기억하는 자리 수 |
| `tripcanvas.world-station.cache-ttl` | `7d` | 찾은 역을 기억하는 시간 |

## 가계부 환율 (`exchange`)

[결정 0094](../docs/decisions/0094-ledger-currency-row-rate-krw-settlement.md)를 옮긴다. `ExchangeRateController`가 `GET /api/exchange-rates/{currency}`를 받고 `ExchangeRateClient`가 Frankfurter의 `GET /v2/rate/{currency}/KRW`를 부른다.

- 보내는 것은 통화 코드뿐이다. 요청에 `User-Agent: tripcanvas-trip-planner`를 붙인다. 키가 없다.
- 받은 값은 통화마다 메모리에 `cache-ttl`(1시간) 둔다. 실패와 모르는 통화는 두지 않는다. 환율은 카카오 값이 아니라서 둘 수 있다. DB에는 넣지 않는다.
- Frankfurter가 404나 422로 답하면 모르는 통화라서 404 `NOT_FOUND`다. 그 밖의 실패, 시간 초과, 약속과 다른 응답(다른 통화, 원이 아닌 기준, 범위 밖 환율, 날짜 없음)은 502 `EXCHANGE_RATE_UNAVAILABLE`이다.
- 환율의 범위(0.000001 ~ 100,000)는 화면이 문서에 쓰는 범위(`web/src/collab/money.ts`)와 같다. 바꾸면 둘을 같이 바꾼다.
- 로그에는 통화 코드와 상태 코드나 예외 종류만 남긴다. 응답 본문은 남기지 않는다.
- 호출 제한 묶음은 `EXCHANGE_RATES`(`exchange-rates`)다. 서버가 둔 값을 줄 때도 센다.
- 서버는 테스트마다 같은 메모리를 나눠 쓴다. `exchange/ExchangeRateApiTest`는 테스트마다 다른 통화를 쓴다. 두는 시간은 `ExchangeRateClientTest`가 시계를 바꿔 본다.

| 설정 | 기본값 | 뜻 |
| --- | --- | --- |
| `tripcanvas.exchange-rate.base-url` | `${EXCHANGE_RATE_URL:https://api.frankfurter.dev}` | Frankfurter 주소. 비우면 환율 불러오기를 끈다. 테스트는 가짜 카카오 서버로 바꾼다 |
| `tripcanvas.exchange-rate.timeout` | `3s` | 연결과 응답을 기다리는 시간. 넘으면 502 `EXCHANGE_RATE_UNAVAILABLE`이다 |
| `tripcanvas.exchange-rate.cache-ttl` | `1h` | 받은 환율을 통화마다 두는 시간 |

## 이동 시간 (`place`)

[결정 0050](../docs/decisions/0050-travel-time-kakao-route-daily-cap.md)을 옮긴다. `TravelTimeController`가 `GET /api/places/travel-time`을 받는다.

- 걷기는 `GET /v2/routing/walk`, 대중교통은 `GET /v2/routing/publictraffic`을 `start_x`, `start_y`, `end_x`, `end_y`로 부른다. x가 경도다.
- **길찾기를 부르기 전에 꼭 `RouteCallLimit.spend(종류)`를 부른다.** 무료가 종류마다 하루 1,000건이고, 넘으면 돈이 들 수 있다. 새 종류를 더해도 같다.
- 횟수는 `route_call_count` 테이블에 SQL 한 문장으로 센다. 읽고 나서 더하는 두 문장으로 나누지 않는다. 동시에 부르면 상한을 넘는다.
- 이 테이블에 좌표, 걸리는 시간, 부른 사람을 넣지 않는다(결정 0007).
- 카카오는 길이 없어도 200이다. 본문의 `status`를 본다. 모르는 값은 502다.
- 부른 횟수는 지표 `tripcanvas_kakao_route_calls_total{mode}`다. `mode`는 `walk`나 `transit`이다.

| 설정 | 기본값 | 뜻 |
| --- | --- | --- |
| `tripcanvas.routes.daily-limit` | `900` | 종류마다 하루에 카카오를 부르는 횟수. 넘으면 429 `ROUTE_QUOTA_EXCEEDED`다. 한국 시각 자정에 바뀐다 |

## 링크 미리보기 (`preview`)

[결정 0022](../docs/decisions/0022-link-preview-db-cache-and-separate-place-search.md)와 `docs/architecture.md`의 '링크 미리보기'를 옮긴다.

- **남의 페이지는 `LinkFetcher`로만 읽는다.** 다른 HTTP 클라이언트(`RestClient`, JDK `HttpClient`)로 바깥 주소를 읽지 않는다. 내부망 차단이 `LinkFetcher`의 DNS 해석기에 있다.
- **내부망 판단은 `GuardedDnsResolver`가 연결할 때 한다.** 미리 DNS를 물어 확인하고 따로 연결하지 않는다. 두 번째 DNS 답이 다를 수 있다.
- 막는 주소 목록은 `InternalAddresses`에 있다. 바꾸면 `InternalAddressesTest`의 막는 주소와 바로 옆 공용 주소를 함께 고친다.
- 리다이렉트는 HttpClient에 맡기지 않고 `LinkFetcher`가 한 번씩 따라간다. 옮길 때마다 스킴, 카카오맵 여부를 다시 본다.
- 응답을 닫기 전에 요청을 끊는다(`request.cancel()`). 그냥 닫으면 HttpClient가 남은 본문을 끝까지 읽는다.
- 카카오맵 링크는 DNS도 묻지 않는다(결정 0007).
- 캐시(`link_preview`)는 엔티티 없이 `LinkPreviewCache`가 SQL로 다룬다. 성공만 넣는다.
- 붙여 넣은 링크와 페이지 내용은 로그에 남기지 않는다. 실패 이유만 debug로 남긴다.

설정은 `application.yml`의 `tripcanvas.link-preview`다. 새 환경 변수는 없다.

| 설정 | 기본값 | 뜻 |
| --- | --- | --- |
| `timeout` | `3s` | 요청을 받은 때부터 링크를 읽는 전체 시간. 넘으면 그 링크는 `FAILED`다 |
| `cache-ttl` | `1d` | 읽은 미리보기를 다시 쓰는 기간 |

## 사진 (`photo`)

[결정 0034](../docs/decisions/0034-photo-upload-through-api-rustfs.md)와 `docs/architecture.md`의 '사진'을 옮긴다.

- **저장소는 `PhotoStorage`로만 다룬다.** S3 SDK의 모양은 `S3PhotoStorage` 밖으로 내보내지 않는다. 저장소 응답 본문과 키를 로그와 오류에 담지 않는다.
- **형식은 `PhotoType.detect`가 파일 앞 바이트로 정한다.** 요청의 `Content-Type`을 믿지 않는다. 사진은 같은 출처에서 나가므로 HTML을 사진으로 받으면 안 된다.
- 본문은 바이트 그대로 받는다. `Content-Length`가 상한을 넘으면 읽지 않고 413이고, 없어도 상한을 넘는 순간 그만 읽는다.
- **사진을 바이트 배열로 들고 있지 않는다**([결정 0053](../docs/decisions/0053-photo-streaming-and-total-limits.md)). 올릴 때는 임시 파일(`java.io.tmpdir`의 `tripcanvas-photo-*`)로 받아 그 파일을 저장소로 보내고, 끝나면 지운다. 볼 때는 `PhotoStorage.open`이 준 흐름을 응답으로 옮긴다.
  - `StoredFile`은 저장소 연결을 물고 있다. 꼭 닫는다.
  - 보기는 응답에 직접 쓴다. 보내기 전에 실패하면 머리글을 지우고 502이고, 보내는 중이면 `IOException`으로 연결을 끊는다. 오류 본문을 덧붙이면 깨진 사진이 1년 캐시에 남는다.
- 용량은 `PhotoService`가 파일을 넣은 뒤 한 트랜잭션에서 여행 행을 잠그고(`for update`) 합을 다시 세어 지킨다. 행을 넣지 못하면 넣은 파일을 지운다.
- 저장소 전체 상한은 이어서 advisory lock(`photo-total`)을 잡고 `photo`와 `trip_photo_cleanup`의 크기를 더해 지킨다. 잠그는 순서는 여행 행, 전체 순이다. 전체를 잠근 채 저장소를 부르지 않는다.
- 사진 받기 응답에는 `Cache-Control: private, immutable`과 `Content-Security-Policy: sandbox`를 붙인다.
- 버킷이 없으면 처음 올릴 때 만든다. 저장소가 늦게 떠도 서버는 뜬다.

설정은 `application.yml`의 `tripcanvas.photos`다.

| 설정 | 기본값 | 뜻 |
| --- | --- | --- |
| `endpoint` | `${S3_ENDPOINT}` | S3 호환 저장소 주소. 비어 있으면 사진 API가 502다 |
| `region` | `${S3_REGION:us-east-1}` | 서명 지역. RustFS는 아무 값이나 받는다 |
| `bucket` | `${S3_BUCKET:tripcanvas-photos}` | 버킷 |
| `access-key-id`, `secret-access-key` | `${S3_ACCESS_KEY_ID}`, `${S3_SECRET_ACCESS_KEY}` | 접근 키 |
| `max-size` | `5MB` | 사진 한 장의 상한. 넘으면 413 `PHOTO_TOO_LARGE`다 |
| `trip-quota` | `500MB` | 여행 하나의 사진 크기 합. 넘으면 409 `PHOTO_QUOTA_EXCEEDED`다 |
| `total-quota` | `${PHOTO_TOTAL_QUOTA:10GB}` | 모든 여행의 사진 크기 합. 지운 여행의 남은 파일도 센다. 넘으면 409 `PHOTO_STORAGE_FULL`이다. 비면 서버가 뜨지 않는다 |
| `timeout` | `10s` | 저장소 연결과 응답 시간. 넘으면 502 `STORAGE_UNAVAILABLE`이다 |
| `cleanup-delay` | `1h` | 여행을 지운 뒤 사진 파일을 지우기까지 기다리는 시간. `timeout`의 두 배보다 훨씬 길게 둔다 |
| `cleanup-interval` | `10m` | 지운 여행의 파일을 정리하는 주기. 실패하면 이만큼 뒤에 다시 한다 |

### 지운 여행의 사진 정리

[결정 0042](../docs/decisions/0042-trip-photo-cleanup-and-backup.md)를 `PhotoCleanup`이 옮긴다.

- **여행을 지우는 코드는 같은 트랜잭션에서 `PhotoCleanup.schedule(여행 id)`를 부른다.** 거기서 저장소를 부르지 않는다. 여행 행을 지우기 전에 불러야 사진 크기의 합이 적힌다.
- 저장소의 파일은 `PhotoStorage.deleteTrip(여행 id)`로만 한꺼번에 지운다. 접두사를 문자열로 받는 메서드를 만들지 않는다.
- 저장소 안의 이름은 `PhotoStorage.tripPrefix(...)`로 시작한다. 다른 곳에 두면 정리에서 빠진다.
- 할 일 테이블(`trip_photo_cleanup`)은 엔티티 없이 SQL로 다룬다.

## 웹 푸시 (`push`)

[결정 0092](../docs/decisions/0092-comment-push-asked-by-web-sent-by-api.md)를 옮긴다. 화면이 댓글을 쓴 뒤 알림을 부탁하고, API 서버가 웹 푸시(RFC 8030·8291·8292)로 보낸다.

| 파일 | 하는 일 |
| --- | --- |
| `PushController` | `GET /api/push/key`, `PUT /api/trips/{id}/push-subscription`, `POST /api/trips/{id}/comment-notifications` |
| `PushService` | 입력 확인, 구독 적기·지우기, 받는 사람과 기기 고르기, 알림 내용(JSON) 만들기 |
| `PushSender` | VAPID 키를 읽고, 암호화하고, 푸시 서비스에 보낸다. 404·410이면 구독을 지운다 |
| `PushSubscriptions` | `push_subscription`(V13)을 SQL로 다룬다. 엔티티는 없다 |
| `VapidKeys`, `P256`, `WebPushEncryption` | VAPID 서명(ES256), P-256 키, aes128gcm 암호화. JDK 암호 기능만 쓴다 |
| `PushEndpoints`, `CommentPushText` | 받을 푸시 주소 규칙, 알림 제목과 내용 글 |

- **받는 사람은 그 여행에 지금 있는 참여자뿐이다.** 나간 사람, 내보낸 사람, 다른 여행 사람, 보낸 사람은 뺀다. 화면이 보낸 id 목록을 DB로 거른다.
  - 참여자 id(UUID) 꼴이 아닌 값은 400 없이 버린다. 화면은 문서에서 읽은 값을 그대로 보낸다. 틀린 값 하나로 그 장소의 알림이 모두 막히면 안 된다.
  - 부른 사람(`mentions`)이 나를 불렀어요를 켰으면 그것만 보낸다. 껐으면 `followers`에도 있을 때 새 댓글로 보낸다.
- **보낸 사람 이름, 부른 사람 이름, 여행 제목은 DB에서 채운다.** 화면이 보낸 이름을 쓰지 않는다. 글의 `<@참여자 id>`는 `@이름`이 되고, 모르는 id는 `@알 수 없는 사람`이다.
- **장소 이름과 댓글 글은 저장하지 않고 로그에 남기지 않는다.** 로그에는 푸시 서비스의 호스트와 상태 코드만 남긴다. 푸시 주소 전체도 남기지 않는다.
- **푸시 주소는 정한 호스트만 받는다**(`endpoint-hosts`). 서버가 사람이 준 주소로 요청을 보내기 때문이다. 받을 때와 보내기 직전에 본다. 리다이렉트는 따라가지 않는다. 남의 페이지를 읽는 일이 아니라서 `LinkFetcher`가 아니라 `PushSender`의 JDK `HttpClient`로 부른다.
- 부탁은 202로 바로 답한다. DB 읽기까지 요청 안에서 하고, 보내기는 가상 스레드(`web-push-*`)에서 기기마다 따로 한다. 실패해도 다시 보내지 않는다.
- 푸시 서비스가 404나 410을 주면 그 주소의 줄을 모든 여행에서 지운다. 다른 상태나 예외는 경고 로그만 남긴다.
- 머리글은 `TTL`, `Content-Encoding: aes128gcm`, `Urgency: normal`, `Authorization: vapid t={JWT}, k={공개 키}`다. 새 댓글에만 `Topic`(여행 id와 핀 id의 SHA-256 앞 32자)을 붙인다.
- 알림 내용은 3000바이트 안이다. 넘으면 글을 더 짧게 자른다. 암호화는 레코드 하나만 쓴다.
- 구독은 여행마다 기기마다 한 줄이다. 같은 여행에서 같은 기기를 다른 참여자가 켜면 그 사람의 줄로 바뀐다. 한 참여자는 기기 10대까지이고 넘으면 가장 오래 다시 적지 않은 줄을 지운다.
- 둘 다 끄는 요청은 푸시가 꺼져 있어도, 기기 키가 없어도 줄을 지운다. 켜는 요청은 푸시가 꺼져 있으면 503 `PUSH_UNAVAILABLE`이다.
- 부탁은 호출 제한 `PUSH`(`push`)로 센다.

설정은 `application.yml`의 `tripcanvas.push`다.

| 설정 | 기본값 | 뜻 |
| --- | --- | --- |
| `public-key`, `private-key` | `${VAPID_PUBLIC_KEY:}`, `${VAPID_PRIVATE_KEY:}` | VAPID 키. 위 '환경 변수'에 있다 |
| `subject` | `${VAPID_SUBJECT:${PUBLIC_ORIGIN:}}` | 서명의 `sub`. 비면 넣지 않는다. 애플은 이 값이 없으면 받지 않는다 |
| `endpoint-hosts` | FCM, 모질라, `*.push.apple.com`, `*.notify.windows.com` | 받는 푸시 주소의 호스트. `*.`은 그 아래 호스트다 |
| `require-https` | `true` | 푸시 주소가 https여야 한다. 테스트만 끈다 |
| `timeout` | `5s` | 푸시 서비스에 연결하고 답을 받는 시간 |
| `ttl` | `1d` | `TTL` 머리글. 기기가 하루 안에 받지 못하면 버린다 |
| `max-devices-per-participant` | `10` | 한 참여자가 켤 수 있는 기기 수 |

## 여행 기록 (`recap`)

[결정 0082](../docs/decisions/0082-trip-recap-saved-summary-link.md)를 옮긴다.

- 기록은 화면이 만든 요약을 `trip_recap.summary`(jsonb)에 그대로 둔다. 서버는 Yjs 문서를 읽지 않는다.
- `RecapService.check`가 Day 번호, 위치, 곳 수, 사진을 본다. 사진은 `photo` 테이블에서 이 여행의 것인지 확인한다. 모양 검사는 `RecapDtos`의 Bean Validation이다.
- 요약 JSON은 `RecapDtos.RecapContent`를 다시 쓴 것이다. 모르는 필드는 버려진다.
- 토큰은 `InviteCodes.generate()`로 만든다. 꼴이 틀리면 DB를 보지 않고 404다.
- 공개 사진은 `trip_recap_photo`에 있는 것만 `PhotoService.send`로 보낸다. `no-store`다.
- 공개 요청은 `RECAP`, `RECAP_PHOTO` 묶음으로 주소마다 센다.

## 호출 제한 (`limit`)

[결정 0045](../docs/decisions/0045-api-rate-limit-in-memory.md)와 `docs/architecture.md`의 '호출 제한'을 옮긴다.

- **카카오나 바깥 페이지를 부르는 API, 로그인 없이 부르는 API를 더하면 `@RateLimited(묶음)`을 붙인다.** 빠뜨리면 세지 않는다.
- `RateLimitInterceptor`가 인증 뒤, 본문을 읽기 전에 센다. 경로가 아니라 부를 메서드의 애너테이션을 본다.
- `RateLimiter`는 키마다 시각 하나만 메모리에 둔다. 다 채워진 기록은 1분마다 지운다.
- 주소는 `request.getRemoteAddr()`로만 읽는다. **`X-Forwarded-For`, `X-Real-IP`를 직접 읽지 않는다.** 개발 서버에서는 누구나 꾸밀 수 있다.
- `server.request.header.forwarded.naming`은 `x-forwarded` 그대로 둔다. Nginx가 `Forwarded` 머리글은 지우지 않는다.
- 막은 횟수는 지표 `tripcanvas_rate_limit_rejected_total{limit, scope}`다. `limit`은 묶음, `scope`는 `person`이나 `address`다. 주소와 참여자 id는 지표와 로그에 남기지 않는다.

설정은 `application.yml`의 `tripcanvas.rate-limit.{묶음}.{person|address}`다. 기본값은 `docs/architecture.md`의 표와 같다. `person`이나 `address`를 빼면 그쪽은 세지 않는다.

| 설정 | 뜻 |
| --- | --- |
| `capacity` | 쉬었다가 한꺼번에 부를 수 있는 횟수 |
| `refill-per-minute` | 1분마다 다시 채워지는 횟수. 하루에 많아야 `capacity + refill-per-minute × 1440`번이다 |

- 환경 변수로도 바꾼다. 예: `TRIPCANVAS_RATELIMIT_PLACES_PERSON_CAPACITY=100000`.
- 기본값을 바꾸면 결정 0045의 계산과 `docs/architecture.md`의 표를 함께 본다.

## 오류

- 오류는 `ApiException(ErrorCode, 설명)`으로 던진다. `error/ApiExceptionHandler`가 ProblemDetail(`application/problem+json`)에 `code`를 붙여 돌려준다.
- 보안 필터의 401·403도 `auth/ProblemSupport`가 같은 처리기로 넘긴다.
- `code`는 `docs/architecture.md` 'API'의 오류 표에 있는 것만 쓴다. 새 코드가 필요하면 문서부터 고친다.
- `CONSENT_REQUIRED`(403)는 지금 판의 약관에 동의하지 않은 사람의 세션 API다. `CONSENT_OUTDATED`(409)는 동의할 때 보낸 판이 지금 판과 다를 때다.
- `WORLD_SEARCH_UNAVAILABLE`(502)은 해외 장소 검색(Photon, 한국어는 Nominatim)이나 해외 가까운 역(Photon)이 꺼져 있거나 실패했을 때다.
- `WORLD_SEARCH_BUSY`(503)는 한국어 검색의 차례가 `max-wait`보다 밀렸을 때다. Nominatim을 부르지 않았다.
- `PLACE_DETAILS_UNAVAILABLE`(502)은 해외 장소의 영업시간(Nominatim `/lookup`)이 꺼져 있거나 실패했을 때다. `PLACE_DETAILS_BUSY`(503)는 그 차례가 `max-wait`보다 밀렸을 때다.
- `WORLD_STATION_BUSY`(503)는 해외 가까운 역의 차례가 `max-wait`보다 밀렸을 때다. Photon을 부르지 않았다.
- `PUSH_UNAVAILABLE`(503)은 VAPID 키가 없어 웹 푸시가 꺼진 서버에서 이 기기 알림을 켤 때다.
- `EXCHANGE_RATE_UNAVAILABLE`(502)은 가계부 환율(Frankfurter)이 꺼져 있거나 실패했을 때다.
- `KAKAO_UNAVAILABLE`(502)은 카카오 로컬 API나 길찾기가 실패했을 때다. 카카오의 4xx·5xx, 3초 시간 초과, 연결 실패, 한도 초과, 약속과 다른 응답을 모두 이것으로 바꾼다. 우리 입력 오류는 카카오를 부르기 전에 400 `VALIDATION`으로 막는다.

## 코드 구조

- 기능별 패키지로 나눈다: `auth`, `account`, `error`, `limit`, `trip`, `participant`, `invite`, `place`, `exchange`, `preview`, `photo`, `recap`, `push`.
- `place`는 카카오 로컬 API와 길찾기, 해외 장소 검색(Photon, Nominatim), 해외 가까운 역(Photon)을 대신 부른다. `PlaceController`와 `TravelTimeController`가 입력을 확인하고, `KakaoLocalClient`가 카카오를 불러 응답 모양(`PlaceDtos`)으로 옮긴다. 카카오 응답의 모양은 `KakaoLocalClient` 밖으로 내보내지 않는다.
- 요청·응답 모양은 패키지마다 `…Dtos`의 record로 둔다. 이름과 모양은 `docs/architecture.md`의 'API'를 그대로 따른다.
- 엔티티는 기본 생성자를 `protected`로 두고, 바꿀 수 있는 필드에만 setter를 둔다.

## 테스트

- 통합 테스트 클래스에는 `@ApiIntegrationTest`만 붙인다. 실제 PostgreSQL(Testcontainers, `postgres:18-alpine`)과 실제 서버 포트로 돈다. 모든 클래스가 컨텍스트와 컨테이너 하나를 나눠 쓴다.
- 데이터를 지우지 않는다. 테스트마다 `TestSupport.newKakaoId()`로 다른 사람을 만들어 섞이지 않게 한다.
- 로그인은 `TestSupport.kakaoLogin(...)`(spring-security-test의 `oauth2Login()`)으로 한다. 요청 전에 지금 판의 약관 동의 줄을 넣는다(결정 0093). 동의하지 않은 사람은 `TestSupport.newcomerLogin(...)`으로 로그인한다.
- 세션 쿠키가 실제로 어떻게 오가는지 볼 때는 실제 서버 포트로 로그인을 끝까지 돌린다(`auth/BrowserSessionTest`). 카카오 토큰 발급과 사용자 정보는 `FakeKakaoConfiguration`이 흉내 낸다. `code`에 카카오 회원번호를 넣는다.
- CSRF는 `TestSupport.xsrf()`로 붙인다. spring-security-test의 `csrf()`는 쓰지 않는다. 공유 컨텍스트의 CSRF 저장소를 바꿔 놓아서 뒤 테스트가 실제 쿠키를 받지 못한다.
- 토큰 내용은 `TestSupport.verifiedClaims(...)`로 서버와 따로 서명을 확인하고 읽는다.
- 카카오 로컬 API와 연결 끊기는 `FakeKakaoLocalServer`(JDK HTTP 서버)가 흉내 낸다. `FakeKakaoConfiguration`이 띄우고 `tripcanvas.kakao.local.base-url`과 `tripcanvas.kakao.unlink.base-url`을 그 주소로 바꾼다. Photon(`tripcanvas.photon.base-url`), Nominatim(`tripcanvas.nominatim.base-url`), Frankfurter(`tripcanvas.exchange-rate.base-url`)도 같은 서버가 흉내 낸다. 경로는 `/api`, `/reverse`, `/search`, `/lookup`, `/v2/rate/{통화}/KRW`다. 경로마다 `reply(...)`로 응답을 정하고, `requests()`로 받은 요청(헤더, 디코딩한 파라미터와 form 본문)을 본다. 모든 클래스가 나눠 쓰므로 쓰는 테스트는 앞뒤로 `reset()`을 부른다.
- 한국어 검색의 캐시는 컨텍스트가 나눠 쓴다. 쓰는 테스트는 앞뒤로 `NominatimClient.forgetCached()`를 부른다. 해외 장소의 영업시간은 `OsmPlaceDetails.forgetCached()`다. 차례를 나눠 쓰는 것과 503은 `OsmPlaceDetailsTest`가 따로 만든 클라이언트로 본다. 테스트는 서버 전체 간격을 10ms로 줄인다(`ApiIntegrationTest`). 1초 간격과 503은 `NominatimClientTest`가 따로 만든 클라이언트로 본다.
- 해외 가까운 역도 같다. 쓰는 테스트는 앞뒤로 `WorldStationClient.forgetCached()`를 부른다. 간격과 503, 캐시 기간은 `WorldStationClientTest`가 본다. 같은 이름의 파라미터(`osm_tag`)가 여럿이면 `FakeKakaoLocalServer.Request.rawQuery()`로 본다.
- 탈퇴하는 테스트는 가짜 서버의 연결 끊기 경로에 응답을 정해 둔다. 정하지 않으면 404라 `kakao_unlink`에 줄이 남는다.
- 연결 끊기의 주기 작업도 테스트에서 돌지 않는다(`retry-interval=1d`). `account/AccountApiTest`가 `run()`을 직접 부른다. 어드민 키가 없을 때는 `KakaoUnlink`를 키 없이 따로 만들어 본다.
- 참여자 토큰은 DB에 그 참여자가 있어야 받는다. 여행 내용과 상관없는 테스트는 `TestTrips`로 여행과 참여자 행을 넣고 토큰을 받는다(`token(권한)`, `newMember(권한)`, `join(여행 id, 권한)`).
- 사진 저장소는 `TestcontainersConfiguration`의 RustFS 컨테이너(`rustfs/rustfs:1.0.7`)다. 테스트는 사진 한 장 64KB, 여행 하나 150KB로 상한을 줄인다(`ApiIntegrationTest`). 서버는 앞 바이트만 보므로 앞머리만 맞춘 작은 파일로 시험한다.
- 저장소 전체 상한은 모든 테스트가 DB를 나눠 쓰므로 HTTP로 시험하지 않는다. `PhotoTotalQuotaTest`가 "지금 쓰는 양 + 여유"를 상한으로 한 `PhotoService`를 따로 만든다.
- 여행 수 상한은 테스트에서 5개다. 한 사람으로 여행을 5개 넘게 만들지 않는다.
- 사진 정리의 주기 작업은 테스트에서 돌지 않는다(`cleanup-interval=1d`). `PhotoCleanupTest`가 `run()`을 직접 부르고, `run_after`를 앞당겨 기다리는 시간을 건너뛴다.
- 길찾기의 하루 상한은 모든 테스트가 오늘 날짜의 행을 나눠 쓴다. 진짜로 부르는 테스트는 앞뒤로 횟수를 0으로 돌린다(`place/TravelTimeApiTest`). 날짜가 바뀌는 것은 `RouteCallLimitTest`가 시계를 2031년에 세워 본다.
- 호출 제한은 테스트에서 장소 API를 사람마다 60번, 초대 API를 주소마다 500번으로 바꾼다(`ApiIntegrationTest`). 한 토큰으로 장소 API를 60번 넘게 부르는 테스트를 쓰지 않는다.
  - 주소로 막히는 것은 MockMvc의 `setRemoteAddr`로 다른 주소를 써서 시험한다. 다른 테스트가 쓰는 127.0.0.1을 다 쓰지 않는다.
  - Nginx 뒤의 주소는 `limit/ForwardedAddressTest`가 본다. 운영 설정이 달라 DB 없이 작은 컨텍스트를 따로 띄운다.
- 웹 푸시의 푸시 서비스는 `FakePushServer`(127.0.0.1의 JDK HTTP 서버)가 흉내 낸다. `FakePushConfiguration`이 띄운다.
  - 테스트마다 `newEndpoint()`로 새 푸시 주소를 받아 기기 하나처럼 쓴다. 그래서 `reset()`이 없다. 정하지 않은 주소는 201이고, `reply(주소, 상태)`로 바꾼다.
  - `ApiIntegrationTest`가 VAPID 키(RFC 8291 부록 A의 보내는 쪽 키)를 넣고, 푸시 주소 규칙을 `127.0.0.1`, `localhost`의 http로 푼다.
  - 기기는 `push/PushReceiver`다. 키 한 쌍과 인증 값을 만들고, 받은 본문을 서버 코드와 따로 짠 코드로 푼다.
  - 보내기는 뒤에서 하므로 `await(주소, 개수)`로 5초까지 기다린다. "보내지 않는다"는 받아야 하는 기기에 닿은 것을 본 뒤 잠깐 더 기다려 본다.
  - 암호화는 `WebPushEncryptionTest`가 RFC 8291 부록 A의 값으로 본다. 키가 없는 서버는 `PushDisabledTest`가 `PushService`를 따로 만들어 본다.
- 링크 미리보기가 읽는 사이트는 `FakeSitesConfiguration`이 흉내 낸다. 실제 DNS와 인터넷을 쓰지 않는다.
  - 공용 사이트는 127.0.0.2의 `FakeSiteServer`이고 `*.site.test` 이름으로 부른다. 테스트의 `AddressGuard`는 운영 규칙에서 이 주소 하나만 통과시킨다.
  - 내부망 서버는 127.0.0.1의 `FakeSiteServer`다. 차단 테스트는 여기에 요청이 하나도 오지 않았는지 본다.
  - 가짜 DNS(`FakeDns`)는 `put(이름, 주소...)`로 정한다. IP 문자열과 `localhost`는 JDK가 그대로 읽는다. 물어본 이름은 `lookups()`로 본다.
  - 캐시를 나눠 쓰므로 테스트마다 경로를 새로 짓는다.
