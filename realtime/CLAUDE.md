# realtime/

실시간 서버다. Hocuspocus(Node, TypeScript)로 Yjs 문서를 퍼뜨린다. 참여자 토큰을 확인하고, 문서를 PostgreSQL에 저장한다.

## 명령

이 폴더에서 실행한다. Node 24와 npm을 쓴다(`.nvmrc`).

| 명령 | 하는 일 |
| --- | --- |
| `npm ci` | 의존성 설치 |
| `npm run dev` | 파일이 바뀌면 다시 뜨는 서버. 루트 `.env`가 있으면 읽는다 |
| `npm run build` | `dist/`로 컴파일 |
| `npm start` | 빌드한 서버 실행 |
| `npm test` | Vitest 한 번 실행. Docker가 켜져 있어야 한다 |
| `npm run lint` | ESLint와 Prettier 검사 |
| `npm run format` | Prettier로 고치기 |
| `npm run typecheck` | 테스트까지 포함한 타입 검사 |

- 서버를 띄우기 전에 DB를 띄우고 API 서버를 한 번 띄워야 한다. 테이블은 API 서버의 Flyway가 만든다.
- 서버는 시작할 때 `yjs_document`와 `trip_summary` 테이블, `participant.removed_at` 열이 있는지 본다. 없으면 뜨지 않는다.
- 운영 이미지는 `Dockerfile`이 만든다(`node` 사용자로 `node dist/index.js`). 값은 루트 `.env` 대신 컨테이너 환경 변수로 받는다. 띄우는 것은 `infra/compose.prod.yml`이다.

## 환경 변수

| 이름 | 기본값 | 뜻 |
| --- | --- | --- |
| `REALTIME_PORT` | `1234` | 서버가 받을 포트 |
| `JWT_SECRET` | 없음 | 참여자 토큰의 서명 키. 문자열의 UTF-8 바이트를 그대로 키로 쓴다. 32바이트 이상이어야 한다 |
| `POSTGRES_HOST` | 없음 | DB 주소 |
| `POSTGRES_PORT` | `5432` | DB 포트 |
| `POSTGRES_DB` | 없음 | DB 이름 |
| `POSTGRES_USER` | 없음 | DB 사용자 |
| `POSTGRES_PASSWORD` | 없음 | DB 비밀번호 |

값은 루트 `.env`에 둔다. `JWT_SECRET`과 `POSTGRES_*`는 API 서버와 같은 값을 쓴다. 비어 있으면 서버가 뜨지 않는다. 새 변수는 루트 `.env.example`의 `# --- 실시간 서버 ---` 구역에 넣는다.

## 폴더

```
src/
  index.ts    시작점. 설정을 읽고, 테이블을 확인하고, 접근 알림을 듣고, 서버를 띄운다
  config.ts   환경 변수 읽기
  token.ts    참여자 토큰(JWT) 확인, 토큰으로 열 수 있는 문서 이름
  access.ts   참여자가 아직 여행에 있는지 보기(participant), 접근 알림 듣기(LISTEN)
  storage.ts  PostgreSQL 읽기·쓰기 (yjs_document, trip_summary)
  limits.ts   한 사람이 서버를 멈추지 못하게 두는 상한, Origin 확인, 로그에 남길 이름
  server.ts   Hocuspocus 서버 만들기. 경로, 상한, 토큰, 참여자 확인, 저장을 잇는다
  *.test.ts   테스트. 소스 옆에 둔다
```

## 동작

- **WebSocket은 `/realtime` 경로로만 받는다.** 다른 경로의 업그레이드는 404로 끊는다. Vite와 Nginx가 경로를 바꾸지 않고 넘긴다(결정 0014).
- **Origin:** 브라우저가 보낸 `Origin`의 주소가 `Host`와 다르면 403으로 끊는다(결정 0051). `Origin`이 없으면 브라우저가 아니라서 받는다. 프록시를 바꿀 때 `Host`를 바꾸지 않는다.
- **상한:** `limits.ts`의 `DEFAULT_LIMITS`다(결정 0051). 토큰을 확인하기 전부터 본다.
  - 소켓이 1,000개를 넘으면 업그레이드를 503으로 거절한다.
  - 토큰을 확인받기 전에 256KiB를 넘게 보내면 끊는다. 메시지가 다 오기 전에 TCP 소켓에서 잰다(`OpenSockets`).
  - 메시지 하나가 32MiB를 넘으면 1009로, 메시지·바이트·토큰·통째로 달라는 요청을 쏟아 내거나 접속 상태 하나가 16KiB를 넘으면 4429로 소켓을 닫는다. 화면은 끊김으로 보고 다시 연결한다.
  - **메시지 하나의 상한을 줄이지 않는다.** 화면은 다시 연결하면 같은 변경을 또 보낸다. 넘는 변경이 있는 문서는 끝없이 끊긴다.
  - 쌓인 답이 8MiB를 넘은 채로 또 통째로 달라고 하거나 60초 동안 줄지 않으면 끊는다. 넘었다고 바로 끊지 않는다. 큰 문서를 느리게 받는 화면이 끝없이 끊긴다.
  - 모든 소켓에 쌓인 답의 합은 128MiB, 다 오지 않은 메시지의 합은 64MiB까지다. 넘으면 가장 큰 소켓부터 끊는다. 컨테이너 메모리(384MB)를 바꾸면 이 값도 다시 본다.
  - 운영체제가 들고 있는 양이 달라서 쌓이는 모습이 Windows와 Linux에서 다르다. 이 값을 바꾸면 CI(Linux) 결과를 본다.
  - 소켓 하나는 문서를 20개까지 연다. 화면은 문서마다 소켓을 따로 쓴다.
  - 연결 하나는 접속 상태를 10개까지 띄운다. 넘는 것은 퍼뜨리지 않고 버린다.
- **로그의 문서 이름:** 로그인 전에 받은 이름은 `safeName`으로 줄바꿈을 지우고 100자에서 자른다.
- **토큰:** HS256 서명, `iss = tripcanvas`, `exp`를 확인한다. `sub`와 `trip`은 UUID, `role`은 `EDIT`나 `VIEW`여야 한다.
- **문서 이름:** 토큰의 `trip`으로 만든 여행 문서 `trip:{여행 id}`와 그 여행의 핀 페이지 `page:{여행 id}:{핀 id}`만 열 수 있다(`canOpenDocument`, 결정 0028).
  - 핀 id는 소문자 UUID여야 한다. 그 핀이 여행 문서에 있는지는 보지 않는다. 서버는 문서를 읽지 않고, 지운 핀도 되돌리면 돌아온다.
  - 핀 페이지도 보기 권한이면 읽기 전용이다. 저장은 여행 문서와 같고, 여행 요약은 쓰지 않는다.
- **참여자 확인:** 토큰과 문서 이름이 맞으면 `participant` 행을 읽는다(`PostgresAccess`, 결정 0036). 행이 없거나, 토큰의 여행과 다르거나, `removed_at`이 있으면 거절한다. 내보낸 사람과 지운 여행의 토큰이 여기서 막힌다.
  - 연결이 붙은 뒤(`connected`) 한 번 더 본다. 확인과 연결 사이에 내보낸 알림은 이 연결을 찾지 못하기 때문이다.
- **거절:** 하나라도 틀리면 그 문서 연결을 거절한다. 공급자는 `authenticationFailed`를 받는다. 이유(`reason`)는 둘이다.
  - `permission-denied`: 토큰이 틀렸거나, 만료됐거나, 다른 여행의 문서다. 내보낸 참여자와 지운 여행도 이것이다. 서명·만료·iss·문서 이름·참여자를 구분하지 않는다. 자세한 이유는 서버 로그에만 남긴다.
  - `document-unavailable`: 토큰은 맞지만 문서를 열지 못했다. 참여자나 문서를 DB에서 읽지 못했거나 저장본이 깨졌다. DB 장애면 잠시 뒤 다시 연결하면 된다. 저장본이 깨졌으면 다시 연결해도 낫지 않는다. 서버 로그에 남는다.
  - `document-unavailable`이면 공급자는 `authenticated`를 먼저 받고 곧 `authenticationFailed`를 받는다. Hocuspocus가 문서를 열기 전에 인증 성공을 보내기 때문이다.
  - 토큰과 관계없는 실패에는 `permission-denied`를 쓰지 않는다. 화면은 `permission-denied`를 받으면 토큰을 버리기 때문이다.
  - Hocuspocus는 reason 없이 던진 오류를 `permission-denied`로 보낸다. 그래서 `onLoadDocument`에서 나가는 오류에는 모두 `document-unavailable`을 단다. 불러온 저장본도 그 안에서 적용한다.
- **보기 권한:** `role`이 `VIEW`면 읽기 전용 연결이다. 공급자는 `authenticated`에서 `readonly`를 받는다. 서버는 그 연결의 문서 변경을 적용하지 않는다. 접속 상태(awareness)는 주고받는다.
- **context:** 확인한 `participantId`, `tripId`, `role`을 연결의 context에 둔다.
- **내보내기, 나가기, 권한 올리기, 여행 지우기:** API 서버가 같은 트랜잭션에서 `pg_notify('tripcanvas_access', payload)`를 보낸다. payload는 `{여행 id}:{참여자 id}`(내보내기, 참여자가 스스로 나가기([결정 0085](../docs/decisions/0085-leave-trip-same-as-remove.md)), 권한 올리기([결정 0103](../docs/decisions/0103-participant-role-stored-raise-only.md)))나 `{여행 id}`(여행 지우기)다. 나가기도 이 서버에서는 내보내기와 같다. 권한을 올린 사람은 다시 봐도 여행에 있어서 닫지 않고, 참여자 목록 알림만 간다.
  - `AccessWatcher`가 전용 연결로 `LISTEN tripcanvas_access`를 한다.
  - 알림을 받으면 `handleAccessNotice`가 그 여행의 여행 문서와 핀 페이지 연결을 참여자마다 한 번씩 다시 본다(`recheckConnections`). 없어진 참여자의 연결은 `permission-denied` 이유로 닫는다.
  - 다 본 뒤 그 여행 문서(`trip:*`)의 남은 연결에 상태 없는 메시지 `PARTICIPANTS_CHANGED`(`{"type":"participants"}`)를 보낸다(`announceParticipantsChanged`, [결정 0091](../docs/decisions/0091-color-only-while-in-trip-and-participants-notice.md)). 화면은 받으면 참여자 목록을 다시 받는다. 핀 페이지에는 보내지 않는다. 모양을 바꾸면 `web/src/realtime/serverNotice.ts`도 고친다.
  - 닫힌 화면은 다시 인증하고, 그때 `permission-denied`로 거절되어 토큰을 버린다.
  - 다시 보다 DB가 실패하면 `document-unavailable` 이유로 닫는다(`RECHECK_FAILED_CLOSE`). 다음 알림이 언제 올지 몰라서다. 화면은 토큰을 지키고 다시 들어오고, 그때 `onAuthenticate`가 다시 본다. 붙은 뒤(`connected`) 다시 볼 때도 같다.
  - LISTEN 연결이 끊기면 1초부터 두 배씩 30초까지 기다렸다 다시 연결한다. 다시 열리면 모든 열린 연결을 한 번 다시 보고, 열린 여행 문서마다 `PARTICIPANTS_CHANGED`를 보낸다. 끊긴 사이 놓친 알림 때문이다.
  - 연결이 끊기는 것(탭 닫기)으로는 보내지 않는다.
  - LISTEN 연결은 오래 논다. 반쯤 끊겨도 오류가 오지 않을 수 있어서 `keepAlive`를 켜고 30초마다 `select 1`을 보낸다. 실패하면(쿼리 제한 10초) 끊긴 것으로 보고 다시 연결한다.
- **저장:** 문서를 열 때 `yjs_document`에서 읽는다. 변경이 멈추고 2초 뒤에, 계속 고쳐도 10초마다 `name`으로 덮어쓴다. 마지막 연결이 끊기면 바로 저장한다.
- **DB 실패:** 읽기는 간격을 늘려 4번까지 해 보고, 안 되면 `document-unavailable`로 거절한다. 저장은 성공할 때까지 1초에서 10초까지 간격을 늘려 다시 한다. 그동안 문서를 메모리에서 내리지 않는다. 서버를 끝내는 중이면 문서마다 한 번만 더 해 보고 끝낸다.
- **같은 내용은 다시 쓰지 않는다:** 마지막으로 저장한 내용의 지문(SHA-256)과 같으면 건너뛴다. 상태 벡터로 비교하지 않는다. 지우기는 상태 벡터를 바꾸지 않기 때문이다.
- **DB 대기 제한:** 연결 5초, 쿼리 10초(서버 쪽 `statement_timeout`)다. DB가 멈춰도 저장이 끝없이 걸려 있지 않는다.
- **여행 요약:** `trip:*` 문서를 저장할 때 같은 트랜잭션에서 `trip_summary`에 `pins` 맵의 크기를 덮어쓴다(결정 0010). 자리와 지운 장소 기록(`deletedPins`, 결정 0078)은 세지 않는다.
- **지운 여행:** `yjs_document.trip_id`는 문서 이름에서 꺼낸 생성 열이고 `trip`을 `on delete cascade`로 가리킨다(api V4). 여행을 지우면 DB가 저장본도 지운다.
  - 지운 여행의 문서를 늦게 저장하면 외래 키 `yjs_document_trip_id_fk`가 막는다. `PostgresStorage`는 이 오류면 되돌리고 저장하지 않은 채 정상으로 끝낸다. 다시 하지 않는다.
  - 그래서 `trip` 행이 없는 문서는 저장되지 않는다. 테스트도 저장을 보려면 `insertTrip`을 먼저 한다.
  - **잠금 순서:** 저장은 트랜잭션 처음에 `select 1 from trip where id = $1 for key share`로 여행 행부터 잡는다. 여행 지우기는 `trip`을 잠근 뒤 `trip_summary`, `yjs_document` 순서로 지운다. 저장이 `yjs_document`를 먼저 잡으면 서로 기다리다 교착이 난다. 여행 행이 없으면 저장하지 않고 끝낸다.

## 테스트

- `server.test.ts`는 실제 서버를 띄우고 `@hocuspocus/provider`로 붙는다.
- DB 실패와 저장 간격은 메모리 가짜 저장소(`MemoryStorage`)와 짧은 간격(`timing` 옵션)으로 확인한다.
- 토큰과 관계없는 실패가 `permission-denied`로 새지 않는지는 '토큰과 관계없는 실패의 거절 이유' 묶음이 본다.
- 핀 페이지의 이름 확인, 저장, 보기 권한은 '핀 페이지' 묶음이 본다.
- 참여자 확인이 필요 없는 테스트는 모두 들이는 가짜(`ALLOW_ALL`)로 띄운다. 내보내기와 여행 지우기는 '내보내기와 여행 지우기' 묶음이 실제 `participant` 행과 `pg_notify`로 본다(`startWatchedServer`). 참여자 목록 알림도 여기서 본다. `connect`가 받은 상태 없는 메시지를 `statelessMessages`에 모은다.
- DB는 Testcontainers로 `postgres:18-alpine`을 띄운다. 스키마는 `../api/src/main/resources/db/migration/*.sql`을 버전 순서대로 실행해 만든다.
- 상한은 `limits.test.ts`가 가짜 시계로, '상한'과 'Origin' 묶음이 실제 서버로 본다. 핀 300개와 10명이 기본 상한에 걸리지 않는 것도 여기서 본다.
- CI(`.github/workflows/realtime.yml`)는 `realtime/`이나 api 마이그레이션이 바뀌면 돈다.

## 규칙

루트 `CLAUDE.md`의 '어기면 안 되는 규칙' 중 이 폴더에 걸리는 것이다.

- **실시간 서버는 문서를 퍼뜨리고 저장만 한다.** 핀, 투표, 확정의 규칙은 `web/src/collab/`에 있다. 서버가 문서를 읽고 고치지 않는다. 여행 요약의 핀 수를 세는 것만 예외다.
- **접속 상태(awareness)는 저장하지 않는다.** 커서, 보는 영역, 드래그 중 위치는 메모리에서만 오간다.
- **토큰 서명과 `participant` 행을 확인한다.** API 서버에는 묻지 않는다. API 서버가 멈춰도 문서를 연다(결정 0014, 0036).
- **테이블을 만들거나 고치지 않는다.** 있는 테이블에 읽고 쓰기만 한다(결정 0013).

서버 설정이나 저장 방식을 바꾸면 `docs/architecture.md`를 같이 고친다.
