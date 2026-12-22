# 어떻게 구성하는가

서버는 둘이다. 정해진 데이터와 바깥과 통하는 일은 API 서버(Spring Boot)가, 여럿이 같이 고치는 데이터는 실시간 서버(Hocuspocus)가 맡는다.

```
브라우저 (React 한 페이지 앱)
  ├─ HTTPS ────────▶ API 서버 (Spring Boot) ──▶ PostgreSQL
  │                    ├─▶ 파일 저장소 (S3 호환, 사진)
  │                    ├─▶ 카카오 API (장소 검색, 길찾기, 로그인, 연결 끊기)
  │                    ├─▶ 외부 페이지 (링크 미리보기)
  │                    └─▶ 푸시 서비스 (구글, 애플, 모질라, 마이크로소프트. 댓글 알림)
  ├─ WebSocket ────▶ 실시간 서버 (Hocuspocus) ─▶ PostgreSQL (Yjs 저장본)
  └─ 카카오맵 JS SDK
```

Nginx가 맨 앞에서 화면 빌드 결과를 내주고, API와 WebSocket 요청을 각 서버로 넘긴다.

## 무엇을 어느 서버가 맡는가

| 일 | 맡는 곳 |
| --- | --- |
| 핀, 동선, 투표, 숙소 확정, 핀 페이지 | 브라우저가 Yjs 문서에 바로 쓴다. 실시간 서버가 퍼뜨리고 저장한다 |
| 커서, 커서 옆의 글, 보는 영역, 드래그 중 위치 | 접속 상태(awareness)로만 주고받는다. 저장하지 않는다 |
| 로그인, 여행·참여자·초대 관리 | API 서버 |
| 카카오 장소 검색, 이동 시간, 링크 미리보기, 가계부 환율 | API 서버가 대신 부른다. 키를 브라우저에 두지 않는다 |
| 사진 | 브라우저가 줄여서 API 서버에 올리고, API 서버가 파일 저장소에 넣는다. 볼 때도 API 서버를 거친다([결정 0034](decisions/0034-photo-upload-through-api-rustfs.md)) |
| 댓글 알림 | 브라우저가 댓글을 문서에 쓴 뒤 받을 사람을 계산해 API 서버에 부탁하고, API 서버가 웹 푸시로 보낸다([결정 0092](decisions/0092-comment-push-asked-by-web-sent-by-api.md)) |

**핀·투표·확정을 API로 보내지 않는다.** Yjs 문서에 바로 써야 모두의 화면에 1초 안에 뜨고, 연결이 끊겨도 계속 쓸 수 있다. API 서버는 Yjs 문서를 읽거나 고치지 않는다.

## 쓰는 기술

| 부분 | 쓰는 것 | 이유 |
| --- | --- | --- |
| 화면 | React + TypeScript + Vite | Yjs, BlockNote, 카카오맵 SDK가 모두 브라우저에서 돈다. 서버 일은 Spring Boot가 맡아 Next.js의 서버 기능이 필요 없다 |
| 지도 | 카카오맵 JS SDK | 국내 장소·주소 데이터가 정확하고 장소 검색 API와 짝이 맞는다 |
| 동시 편집 | Yjs | 충돌 없이 합치는 CRDT 라이브러리다. 끊긴 뒤 합치기와 되돌리기가 기본으로 된다 |
| 블록 에디터 | BlockNote | 노션식 블록 화면과 Yjs 공동 편집이 기본으로 들어 있다 |
| 드래그 정렬 | dnd-kit | 목록 안 순서 변경과 Day 사이 이동을 모두 지원한다 |
| API 서버 | Spring Boot + JPA | 주력 언어인 Java로 짓는다 |
| 실시간 서버 | Hocuspocus (Node) | Yjs 전용 서버다. Java에는 쓸 만한 Yjs 서버가 없어 이것만 Node로 둔다 |
| 로그인 | 카카오 로그인 (Spring Security OAuth2) + 초대 링크 | 여행을 만드는 사람만 로그인한다 |
| DB | PostgreSQL | 여행·초대 정보와 Yjs 저장본(바이너리)을 한곳에 둔다 |
| 파일 | S3 호환 저장소 (RustFS. R2·MinIO로 바꿀 수 있다) | 주소와 키만 바꾸면 다른 저장소로 옮긴다. 저장소는 바깥에 열지 않는다([결정 0034](decisions/0034-photo-upload-through-api-rustfs.md)) |
| 배포 | 서버 한 대 + Docker Compose, GitHub Actions, Grafana | 로그와 지표를 직접 보며 운영해 본다 |

고른 이유와 버린 선택지는 [decisions/](decisions/README.md)에 있다.

## 폴더

```
web/        화면. React + Vite
api/        API 서버. Spring Boot
realtime/   실시간 서버. Hocuspocus
infra/      Docker Compose, Nginx 설정
docs/       문서
```

Yjs 문서를 읽고 쓰는 코드는 `web/src/collab/`에 모으고, 화면 컴포넌트와 분리한 순수 함수로 둔다. 단위 테스트를 쓰기 위해서다([workflow.md](workflow.md)의 테스트 원칙).

- 폴더마다 `CLAUDE.md`(`infra/`는 `README.md`)에 그 폴더의 명령과 규칙이 있다.
- 환경 변수는 루트 `.env` 하나에 둔다. 세 서버와 Compose가 각자 이 파일을 읽는다([결정 0012](decisions/0012-single-root-env-file.md)).

## 데이터 모델

같이 고치는 데이터는 Yjs 문서에, 나머지는 PostgreSQL에 둔다. Yjs 문서의 자세한 구조는 [realtime.md](realtime.md)에 있다.

| 데이터 | 주요 필드 | 저장 위치 | 실시간 |
| --- | --- | --- | --- |
| 여행 | id, 제목, 시작·끝 날짜, 나라(ISO 3166-1 alpha-2, 처음은 `KR`), 지역, 만든 사람, 보관한 시각 | PostgreSQL | 아니오 |
| 초대 | 토큰, 권한(편집·보기), 만료일 | PostgreSQL | 아니오 |
| 참여자 | id, 닉네임, 색, 마지막 접속, 카카오 계정 id(로그인한 사람만), 내보낸 시각, 권한(편집 링크로 들어온 적이 있나) | PostgreSQL | 접속 상태만 |
| 핀 | id, 이름, 카카오 연결(장소 id·검색어) 또는 위도·경도(해외 장소면 OpenStreetMap id도), 카테고리, 만든 사람, 원본 링크, 미리보기 사진 주소, 1박 가격, 한 줄 메모, 확정(한 사람·시각) | 여행 문서의 `pins` | 예 |
| 동선 항목 | id, 핀 id, Day 번호, 순서 키, 머무는 시간 | 여행 문서의 `stops` | 예 |
| 투표 | 핀 id, 참여자 id, 투표 시각 | 여행 문서의 `votes` | 예 |
| 숙소 확정 | 밤 번호, 핀 id, 확정한 사람·시각 | 여행 문서의 `lodging` | 예 |
| 핀 페이지 | BlockNote 블록 | 핀마다 Yjs 문서 `page:{여행 id}:{핀 id}` | 예 |
| 저장한 틀 | 이름, 카테고리, BlockNote 블록 JSON, 저장한 사람·시각 | 여행 문서의 `pageTemplates`([결정 0101](decisions/0101-saved-page-templates-in-trip-document.md)) | 예 |
| 사진 | 여행, 파일 이름, 형식, 크기, 올린 사람, 올린 시각 | 파일 저장소 + PostgreSQL `photo` | 페이지엔 사진 주소만 |
| Yjs 저장본 | 문서 이름, 바이너리, 저장 시각, 여행 id(이름에서 꺼낸 생성 열) | PostgreSQL | — |
| 여행 요약 | 여행 id, 핀 수, 갱신 시각 | PostgreSQL. 실시간 서버가 저장할 때 쓰고 API 서버는 읽기만 한다 | 아니오 |
| 사진 정리 할 일 | 지운 여행 id, 지운 시각, 파일을 지울 시각, 사진 크기의 합 | PostgreSQL `trip_photo_cleanup`. 파일을 지우면 행도 지운다([결정 0042](decisions/0042-trip-photo-cleanup-and-backup.md)) | 아니오 |
| 길찾기 호출 수 | 날짜(한국 시각), 종류, 횟수 | PostgreSQL `route_call_count`. 좌표와 걸리는 시간은 넣지 않는다([결정 0050](decisions/0050-travel-time-kakao-route-daily-cap.md)) | 아니오 |
| 여행 기록 | 여행 id, 링크 토큰, 요약(JSON), 만든·고친 시각 | PostgreSQL `trip_recap`. 여행마다 한 줄이다. 링크를 끄면 줄을 지운다([결정 0082](decisions/0082-trip-recap-saved-summary-link.md)) | 아니오 |
| 여행 기록 사진 | 여행 id, 사진 id, 차례 | PostgreSQL `trip_recap_photo`. 링크로 내줄 사진만 적는다 | 아니오 |
| 약관 동의 | 카카오 회원번호, 이용약관의 판, 개인정보 처리방침의 판, 동의한 시각 | PostgreSQL `terms_consent`. 사람마다 한 줄이다. 새 판에 동의하면 바꾸고, 탈퇴하면 지운다([결정 0093](decisions/0093-kakao-login-terms-consent-and-welcome.md)) | 아니오 |
| 푸시 구독 | 여행 id, 푸시 주소, 참여자 id, 기기의 공개 키와 인증 값, 나를 불렀어요·새 댓글 켬, 만든·고친 시각 | PostgreSQL `push_subscription`. 여행마다 기기마다 한 줄이다. 내보내거나 나가면 지우고, 푸시 서비스가 404·410을 주면 그 주소를 모두 지운다([결정 0092](decisions/0092-comment-push-asked-by-web-sent-by-api.md)) | 아니오 |
| 카카오 연결 끊기 할 일 | 카카오 회원번호, 적은 시각, 다음에 해 볼 시각, 해 본 횟수 | PostgreSQL `kakao_unlink`. 탈퇴할 때 적고, 카카오 연결을 끊으면 지운다([결정 0089](decisions/0089-account-delete-owned-trips-then-unlink.md)) | 아니오 |
| 링크 미리보기 | 주소, 제목, 설명, 사진 주소, 읽은 시각 | PostgreSQL `link_preview` (하루 보관, [결정 0022](decisions/0022-link-preview-db-cache-and-separate-place-search.md)) | 아니오 |
| 커서·보는 지도 | 위도·경도, 지도가 움직인 이유, 선택한 핀 | 서버 메모리만 | 예 |

- **동선 항목을 핀과 나눈 이유:** 한 장소가 여러 날에 들어갈 수 있다. 핀은 장소 하나, 동선 항목은 "그날 몇 번째로 간다"는 기록이다.
- **동선에서 빠진 핀은 후보 목록에 남는다.** 핀을 지우면 그 핀의 동선 항목과 표도 같이 지운다.
- **핀을 지워도 핀 페이지 문서는 남는다.** 되돌리면 같은 핀 id로 돌아와 페이지도 다시 열린다([결정 0029](decisions/0029-pin-delete-keeps-page-document.md)).
- **Yjs 저장본의 `name`은 문서 이름이다.** `trip:{여행 id}`와 `page:{여행 id}:{핀 id}`가 들어간다. V1 마이그레이션의 주석은 `page:{핀 id}`라고 적혀 있지만 이미 적용된 파일이라 고치지 않는다. 이 문서가 맞다.
- **카카오 장소 정보는 장소 id만 저장한다.** 이름·위치·주소·전화는 화면이 볼 때마다 검색해 메모리에만 둔다. API 서버도 카카오 응답을 캐시하지 않는다([결정 0007](decisions/0007-kakao-place-store-id-only.md)).
- **참여자 목록은 API 서버가 준다.** 화면은 접속하지 않은 사람의 이름과 색을 이 목록에서 찾는다. 참여자는 지우지 않는다([결정 0008](decisions/0008-participant-list-from-api.md)).
- **내보낸 참여자는 `removed_at`만 채운다.** 행은 남는다. 두 서버가 이 열을 보고 그 사람의 토큰을 막는다([결정 0036](decisions/0036-invite-settings-remove-and-delete.md)).
- **참여자의 권한은 올리기만 한다.** 편집 링크로 들어온 적이 있으면 `EDIT`, 보기 링크로만 들어왔으면 `VIEW`다. 토큰의 권한과 따로다. 화면은 `VIEW`인 사람을 준비물과 가계부의 인원에서 뺀다([결정 0103](decisions/0103-participant-role-stored-raise-only.md)).
- **색은 지금 있는 참여자만 차지한다.** 나간 사람과 내보낸 사람의 색은 새 참여자가 고른다. 화면은 지난 사람을 회색으로 그린다([결정 0091](decisions/0091-color-only-while-in-trip-and-participants-notice.md)).
- **탈퇴는 내가 만든 여행을 모두 지운다.** 여행 지우기를 여행마다 한 번에 하는 것과 같다. 약관 동의 줄도 지운다. 사람 테이블은 없다. 초대받아 들어간 여행의 참여자 행은 카카오 회원번호가 없어 남는다([결정 0089](decisions/0089-account-delete-owned-trips-then-unlink.md), [0093](decisions/0093-kakao-login-terms-consent-and-welcome.md)).
- **여행을 지우면 DB가 나머지를 지운다.** 참여자, 초대, 여행 요약, 푸시 구독, Yjs 저장본이 `trip`에 `on delete cascade`로 걸려 있다. Yjs 저장본은 이름에서 꺼낸 `trip_id` 생성 열로 건다(결정 0036). 사진 파일은 DB 밖에 있어 API 서버가 나중에 지운다(아래 '사진').
- **PostgreSQL 테이블은 API 서버의 Flyway가 모두 만든다.** 실시간 서버가 쓰는 Yjs 저장본(`yjs_document`)과 여행 요약도 그렇다. 실시간 서버는 테이블을 만들지 않는다([결정 0013](decisions/0013-flyway-owns-schema-uuid-v7.md)).
- **Yjs 저장본 테이블은 실시간 서버만 읽고 쓴다.** API 서버에는 이 테이블의 엔티티가 없다.
- **id는 UUID v7이다.** 여행 id는 주소와 Yjs 문서 이름에, 참여자 id는 투표 키에 들어가기 때문이다.
- **여행의 만든 사람은 그 여행의 참여자 행이다.** `trip.created_by`가 같은 여행의 `participant.id`를 가리킨다.
- **초대의 만료일이 비어 있으면 만료되지 않는다.** 링크를 닫을 때는 만료일에 지금 시각을 넣는다.

## API

API 서버는 바깥과 통하는 일만 맡는다.

- 경로는 모두 `/api`로 시작하고 JSON을 주고받는다.
- 날짜는 `2027-01-10`, 시각은 ISO 8601, id는 UUID 문자열이다.
- 인증은 두 가지다. **세션**은 카카오로 로그인한 만든 사람의 쿠키다. **참여자 토큰**은 `Authorization: Bearer {토큰}`으로 보낸다([결정 0014](decisions/0014-session-cookie-and-participant-jwt.md)).

### 호출 제한

카카오 한도를 쓰거나, 바깥 페이지를 읽거나, 로그인 없이 부르는 요청은 횟수를 센다. 값을 정한 이유는 [결정 0045](decisions/0045-api-rate-limit-in-memory.md)에 있다.

| 묶음 | 요청 | 사람마다 | 주소마다 |
| --- | --- | --- | --- |
| `places` | `GET /api/places/search`, `/address`, `/nearest-station` | 8,000번, 1분에 5번씩 다시 참 | 30,000번, 1분에 10번씩 |
| `world-places` | `GET /api/places/world/search`, `/world/address` | 300번, 1분에 2번씩 | 600번, 1분에 5번씩 |
| `world-korean-search` | `GET /api/places/world/korean-search` | 60번, 1분에 1번씩 | 120번, 1분에 2번씩 |
| `world-place-details` | `GET /api/places/world/details` | 120번, 1분에 2번씩 | 300번, 1분에 5번씩 |
| `world-station` | `GET /api/places/world/nearest-station` | 100번, 1분에 2번씩 | 300번, 1분에 5번씩 |
| `routes` | `GET /api/places/travel-time` | 120번, 1분에 1번씩 | 300번, 1분에 2번씩 |
| `preview` | `POST /api/trips/{id}/candidates/preview` | 40번, 1분에 4번씩 | 150번, 1분에 12번씩 |
| `photo-upload` | `POST /api/trips/{id}/photos` | 120번, 1분에 30번씩 | 600번, 1분에 60번씩 |
| `invite` | `GET /api/invites/{code}`, `POST /api/invites/{code}/join` | 세지 않는다 | 120번, 1분에 60번씩 |
| `recap` | `GET /api/recaps/{token}` | 세지 않는다 | 120번, 1분에 60번씩 |
| `recap-photo` | `GET /api/recaps/{token}/photos/{photoId}` | 세지 않는다 | 600번, 1분에 240번씩 |
| `exchange-rates` | `GET /api/exchange-rates/{currency}` | 60번, 1분에 1번씩 | 300번, 1분에 5번씩 |
| `push` | `POST /api/trips/{id}/comment-notifications` | 60번, 1분에 20번씩 | 300번, 1분에 60번씩 |

- 앞의 수는 한꺼번에 부를 수 있는 횟수다. 쓰면 줄고, 시간이 지나면 다시 찬다.
- 사람은 참여자 토큰의 참여자다. 주소는 접속한 IP다. IPv6는 앞 64비트로 센다.
- 둘 다 있으면 둘 다 지켜야 한다. 넘으면 429 `TOO_MANY_REQUESTS`이고, `Retry-After`에 다시 부를 수 있을 때까지의 초가 있다.
- 막힌 요청은 세지 않는다. 카카오나 바깥 페이지도 부르지 않는다.
- 횟수는 API 서버의 메모리에만 둔다. 서버가 다시 뜨면 처음부터 센다.
- `routes`는 하루 상한이 하나 더 있다. 모두가 부른 것을 합쳐 종류마다 하루 900번이다. 이것은 DB에 센다(아래 '2단계: 이동 시간').

| 상태 | `code` | 언제 |
| --- | --- | --- |
| 429 | `TOO_MANY_REQUESTS` | 위 표의 요청을 정한 횟수보다 많이 불렀을 때 |

### M2: 로그인, 여행, 초대

| 요청 | 인증 | 하는 일 |
| --- | --- | --- |
| `GET /api/me` | 세션 | 로그인한 사람과 약관 동의를 돌려준다. 로그인하지 않았으면 401이다. `XSRF-TOKEN` 쿠키도 심는다 |
| `POST /api/me/consent` | 세션 | 지금 판의 이용약관과 개인정보 처리방침에 동의한다. 판이 다르면 409([결정 0093](decisions/0093-kakao-login-terms-consent-and-welcome.md)) |
| `POST /api/logout` | 세션 | 세션을 끝낸다. 204 |
| `DELETE /api/me` | 세션 | 탈퇴한다. 내가 만든 여행과 약관 동의를 모두 지우고, 카카오 연결 끊기를 적어 두고, 세션을 끝낸다. 204([결정 0089](decisions/0089-account-delete-owned-trips-then-unlink.md)) |
| `POST /api/trips` | 세션 | 여행을 만든다. 만든 사람의 참여자 행과 편집용·보기용 초대를 함께 만든다. 201. 한 사람이 50개까지 가진다([결정 0053](decisions/0053-photo-streaming-and-total-limits.md)) |
| `GET /api/trips` | 세션 | 내가 만든 여행 목록. 최근에 만든 것부터 |
| `POST /api/trips/{id}/token` | 세션 | 만든 사람의 참여자 토큰을 다시 발급한다. 내 여행이 아니면 403 |
| `GET /api/trips/{id}/invites` | 세션 | 편집용·보기용 초대 코드. 권한마다 열린 것 하나다. 내 여행이 아니면 403 |
| `POST /api/trips/{id}/invites` | 세션 | 그 권한의 링크를 새로 만든다. 이전 링크는 만료한다([결정 0036](decisions/0036-invite-settings-remove-and-delete.md)) |
| `DELETE /api/trips/{id}/invites/{role}` | 세션 | 그 권한(`EDIT`, `VIEW`)의 링크를 닫는다. 다시 열 때는 새로 만든다 |
| `DELETE /api/trips/{id}/participants/{participantId}` | 세션 | 참여자를 내보낸다. 그 사람의 토큰과 실시간 연결이 끊긴다. 204 |
| `PUT /api/trips/{id}/archive` | 세션 | 여행을 보관한다. 이미 보관했으면 처음 시각을 둔다. 200, 여행. 내 여행이 아니면 403([결정 0108](decisions/0108-trip-archive-folds-list-stays-editable.md)) |
| `DELETE /api/trips/{id}/archive` | 세션 | 보관을 되돌린다. 보관하지 않은 여행도 200, 여행 |
| `DELETE /api/trips/{id}` | 세션 | 여행을 지운다. 참여자, 초대, 여행 문서가 함께 지워진다. 사진 파일은 한 시간쯤 뒤에 지운다([결정 0042](decisions/0042-trip-photo-cleanup-and-backup.md)). 204 |
| `GET /api/trips/{id}` | 참여자 토큰 | 여행 정보. 토큰의 여행이 아니면 403 |
| `PUT /api/trips/{id}` | 참여자 토큰 | 제목, 기간, 지역을 고친다. 편집 권한이어야 한다. 토큰의 여행이 아니거나 보기 권한이면 403([결정 0033](decisions/0033-trip-period-edit-keeps-day-numbers.md)) |
| `GET /api/trips/{id}/participants` | 참여자 토큰 | 참여자 목록([결정 0008](decisions/0008-participant-list-from-api.md)). 내보낸 사람도 들어 있다. 토큰의 여행이 아니면 403 |
| `POST /api/trips/{id}/leave` | 참여자 토큰 | 이 참여자가 여행에서 나간다. 내보낸 것과 같은 상태가 된다. 이미 나간 토큰도 204다. 만든 사람이거나 토큰의 여행이 아니면 403, 지운 여행이면 401([결정 0085](decisions/0085-leave-trip-same-as-remove.md)) |
| `GET /api/invites/{code}` | 없음 | 초대 화면 정보 |
| `POST /api/invites/{code}/join` | 없음 | 새 참여자로 들어오거나, 고른 기존 참여자로 다시 들어온다. 토큰의 권한은 이번 링크를 따른다([결정 0009](decisions/0009-guest-rejoin-by-picking-name.md)). 편집 링크면 참여자 행의 권한을 `EDIT`으로 올린다([결정 0103](decisions/0103-participant-role-stored-raise-only.md)) |

응답과 요청의 모양은 아래와 같다.

| 이름 | 모양 |
| --- | --- |
| 여행 | `{ "id", "title", "startDate", "endDate", "region", "country", "timeZone", "archivedAt" }`. `timeZone`은 여행 설정에서 고른 시간대이고 고르지 않았으면 null이다. `archivedAt`은 만든 사람이 보관한 시각(ISO 8601)이고 보관하지 않았으면 필드가 없다 |
| 참여자 | `{ "id", "nickname", "color", "owner", "removed", "role" }`. `owner`는 만든 사람만 `true`다. `removed`는 내보냈거나 스스로 나간 사람만 `true`다. `role`은 편집 링크로 들어온 적이 있으면 `"EDIT"`, 보기 링크로만 들어왔으면 `"VIEW"`다. 만든 사람은 `"EDIT"`이다 |
| `GET /api/me`, `POST /api/me/consent` 응답 | `{ "nickname", "consent", "consentRequired" }`. `consent`는 `{ "termsVersion", "privacyVersion", "agreedAt" }`이고 동의한 적이 없으면 `null`이다. 지금 판에 동의하지 않았으면 `consentRequired`가 `true`다 |
| `POST /api/me/consent` 요청 | `{ "termsVersion", "privacyVersion" }`. 화면이 보여 준 판(시행일, `2026-12-21` 꼴)이다 |
| `DELETE /api/me` | 본문 없음. 204 |
| `POST /api/trips`, `PUT /api/trips/{id}` 요청 | `{ "title", "startDate", "endDate", "region", "country", "timeZone" }`. `country`는 빼도 된다. 만들 때 빼면 `"KR"`, 고칠 때 빼면 그대로다. `timeZone`도 빼도 된다. 빈 글은 뺀 것과 같다. 고칠 때 빼면 그대로지만, 나라가 바뀌면 지운다 |
| `PUT /api/trips/{id}` 응답 | 여행 |
| `POST /api/trips` 응답 | `{ "trip": 여행, "participantToken" }` |
| `GET /api/trips` | `[ { 여행의 필드, "pinCount", "participants": [ 참여자 ] } ]`. 참여자는 들어온 순서다 |
| `POST /api/trips/{id}/token` | `{ "participantToken" }` |
| `GET /api/trips/{id}/invites`, `POST /api/trips/{id}/invites`, `DELETE /api/trips/{id}/invites/{role}` 응답 | `{ "edit": 코드 또는 null, "view": 코드 또는 null }`. 닫은 링크는 null이다 |
| `POST /api/trips/{id}/invites` 요청 | `{ "role": "EDIT" 또는 "VIEW" }` |
| `GET /api/trips/{id}/participants` | `[ 참여자 ]` |
| `GET /api/invites/{code}` | `{ "trip": 여행, "role": "EDIT" 또는 "VIEW", "participants": [ 참여자 ], "pinCount" }` |
| `POST /api/invites/{code}/join` 요청 | 새로 들어오면 `{ "nickname", "color" }`, 다시 들어오면 `{ "participantId" }` |
| `POST /api/invites/{code}/join` 응답 | `{ "tripId", "participantId", "role", "participantToken" }` |

- **입력 규칙:** 제목 1~100자, 지역 1~50자, 닉네임 1~30자다. 앞뒤 공백은 지운다. 기간은 `endDate >= startDate`이고 최대 30일이다. 나라는 JDK가 아는 ISO 3166-1 alpha-2 대문자 코드다. 시간대는 JDK가 아는 IANA 시간대 이름이다.
- **나라:** `KR`이면 국내 여행, 나머지는 해외 여행이다. 해외 여행은 지도와 장소 검색이 다르다([결정 0088](decisions/0088-trip-country-and-osm-pins.md)).
- **시간대:** 사람이 고른 값만 둔다. 그 나라의 시간대인지는 화면이 본다. 고르지 않았거나 나라와 맞지 않으면 화면이 나라와 지역 글로 정한다. 국내 여행은 늘 `Asia/Seoul`이다([결정 0095](decisions/0095-trip-time-zone-from-country.md)).
- **색:** 참여자 색 6개 중 하나다(`#2563EB`, `#DB2777`, `#047857`, `#B45309`, `#7048E8`, `#0E7490`). 만든 사람은 `#2563EB`이고 닉네임은 카카오 닉네임이다.
- **색과 인원:** 지금 있는 참여자끼리 색이 겹치지 않는다. 그래서 지금 있는 사람은 6명까지다. 나간 사람과 내보낸 사람은 세지 않고, 그 색은 다시 고른다([결정 0091](decisions/0091-color-only-while-in-trip-and-participants-notice.md)). 여행의 참여자 목록에서는 지난 사람과 새 사람의 색이 같을 수 있다.
- **만든 사람 알아보기:** 화면은 `owner`로 만든 사람을 알아본다. 색으로 알아보지 않는다.
- **내보낸 사람:** 내 여행 목록과 초대 화면의 참여자에서는 뺀다. 그래서 이름을 골라 다시 들어오지 못한다. 여행의 참여자 목록에는 남아 표와 핀의 이름을 찾는다.
- **참여자의 권한:** 새로 들어오면 연 링크의 권한을 적는다. 편집 링크로 이름을 골라 들어오면 `EDIT`으로 올리고, 보기 링크로 들어와도 내리지 않는다. 이 결정 전의 참여자는 `EDIT`이다. 만든 사람이 바꾸는 API는 없다([결정 0103](decisions/0103-participant-role-stored-raise-only.md)).
- **다시 들어오기:** 초대 화면의 참여자 목록에는 만든 사람도 있다. 화면은 "전에 들어왔어요" 목록에서 만든 사람을 뺀다. 만든 사람의 id로 들어오려 하면 403이다([결정 0009](decisions/0009-guest-rejoin-by-picking-name.md)).
- **초대 코드:** 무작위 43자다. 화면은 `{주소}/join/{코드}`로 링크를 만든다.
- **장소 수(`pinCount`):** `trip_summary`에서 읽는다. 행이 없으면 0이다.
- **약관 동의:** 지금 판에 동의하지 않은 사람의 세션 API는 403 `CONSENT_REQUIRED`다. 컨트롤러 메서드가 카카오 로그인(`OAuth2User`)을 받으면 막는다. `GET /api/me`, `POST /api/me/consent`, `DELETE /api/me`, `GET /api/trips`는 동의 전에도 부른다. 로그아웃, 초대, 참여자 토큰 API는 막지 않는다([결정 0093](decisions/0093-kakao-login-terms-consent-and-welcome.md)).
- **오류:** `application/problem+json`(RFC 9457)으로 돌려주고 `code`를 붙인다.

| 상태 | `code` | 언제 |
| --- | --- | --- |
| 400 | `VALIDATION` | 입력 규칙에 어긋날 때 |
| 401 | `UNAUTHORIZED` | 세션이나 토큰이 없거나 틀릴 때. 내보낸 참여자와 지운 여행의 토큰일 때 |
| 403 | `FORBIDDEN` | 내 여행이 아니거나 토큰의 여행이 다를 때, 만든 사람의 id로 초대 링크에 들어오려 할 때, 보기 권한으로 여행을 고치려 할 때, 만든 사람을 내보내려 할 때 |
| 403 | `CONSENT_REQUIRED` | 지금 판의 약관에 동의하지 않은 사람이 세션 API를 부를 때. 위의 넷은 빼고다 |
| 404 | `NOT_FOUND` | 여행, 초대, 참여자가 없을 때. 내보낸 참여자로 다시 들어오거나 다시 내보낼 때 |
| 409 | `COLOR_TAKEN` | 그 여행에 지금 있는 사람이 쓰는 색일 때 |
| 409 | `NO_COLOR_LEFT` | 지금 있는 사람이 색 6개를 모두 써서 새 참여자를 받을 수 없을 때 |
| 409 | `TRIP_LIMIT_EXCEEDED` | 가진 여행이 상한(`tripcanvas.trips.max-per-owner`, 50개)에 닿았을 때 만들려 하면. 하나를 지우면 다시 만들 수 있다 |
| 409 | `CONSENT_OUTDATED` | 동의할 때 보낸 판이 지금 판과 다를 때 |
| 410 | `INVITE_EXPIRED` | 초대의 만료일이 지났을 때. 새로 만들었거나 닫은 링크일 때 |

### M3: 장소

카카오 장소 API를 대신 부른다. 응답을 캐시하거나 저장하지 않는다([결정 0007](decisions/0007-kakao-place-store-id-only.md)). 정한 내용은 [결정 0016](decisions/0016-pin-fields-presence-and-places-api.md)에 있다.

| 요청 | 인증 | 하는 일 |
| --- | --- | --- |
| `GET /api/places/search?query={검색어}&page={1~3}&lat={위도}&lng={경도}` | 참여자 토큰 | 카카오 키워드 검색. 한 쪽에 15개. `lat`과 `lng`은 선택이고, 있으면 그 자리에서 가까운 결과가 먼저 온다([결정 0040](decisions/0040-nearby-search-region-in-pin-query.md)) |
| `GET /api/places/address?lat={위도}&lng={경도}` | 참여자 토큰 | 카카오 좌표→주소 변환 |

| 응답 | 모양 |
| --- | --- |
| 장소 검색 | `{ "places": [ 장소 ], "isEnd" }` |
| 장소 | `{ "placeId", "name", "category", "address", "roadAddress", "phone", "lat", "lng", "placeUrl" }` |
| 주소 찾기 | `{ "address", "roadAddress" }`. 주소가 없는 좌표면 둘 다 `null`이다 |

- **입력 규칙:** `query`는 앞뒤 공백을 지우고 1~100자다. `page`는 1~3이고 없으면 1이다. 위도와 경도는 범위 안의 숫자다. 장소 검색의 `lat`과 `lng`은 둘 다 보내거나 둘 다 뺀다.
- 빈 문자열은 `null`로 바꾼다. `lat`과 `lng`은 숫자다.
- 편집과 보기 권한 모두 부를 수 있다. 토큰의 여행은 보지 않는다.

| 상태 | `code` | 언제 |
| --- | --- | --- |
| 400 | `VALIDATION` | 입력 규칙에 어긋날 때 |
| 401 | `UNAUTHORIZED` | 토큰이 없거나 틀릴 때 |
| 502 | `KAKAO_UNAVAILABLE` | 카카오가 실패하거나 3초 안에 답하지 않을 때, 한도를 넘었을 때 |

### 해외 장소

해외 여행의 장소 검색이다. Photon(OpenStreetMap 데이터)을 대신 부른다. 응답을 저장하지 않는다. 정한 내용은 [결정 0087](decisions/0087-overseas-maplibre-openfreemap-photon.md)에 있다. 한글이 든 검색어는 Nominatim(OpenStreetMap 데이터)으로 찾는다. 정한 내용은 [결정 0096](decisions/0096-korean-overseas-search-nominatim.md)에 있다. 해외 장소의 영업시간, 전화, 웹사이트도 Nominatim에서 받는다. 정한 내용은 [결정 0105](decisions/0105-osm-place-details-nominatim-lookup.md)에 있다. 해외 숙소의 가까운 역도 Photon으로 찾는다. 정한 내용은 [결정 0106](decisions/0106-overseas-nearest-station-photon-railway.md)에 있다.

| 요청 | 인증 | 하는 일 |
| --- | --- | --- |
| `GET /api/places/world/search?query={검색어}&lat={위도}&lng={경도}&zoom={1~18}` | 참여자 토큰 | Photon 검색. 15개까지 한 쪽이다. `lat`과 `lng`은 선택이고, 있으면 그 자리에서 가까운 결과가 먼저 온다. `zoom`은 `lat`·`lng`과 함께만 받고 없으면 10이다 |
| `GET /api/places/world/korean-search?query={한글이 든 검색어}&lat={위도}&lng={경도}&zoom={1~18}` | 참여자 토큰 | Nominatim 검색. 받는 값과 응답은 `/world/search`와 같다. 이름이 한국어로 온다. 화면은 사람이 검색을 누를 때만 부른다 |
| `GET /api/places/world/address?lat={위도}&lng={경도}` | 참여자 토큰 | Photon 좌표→주소 변환 |
| `GET /api/places/world/details?osm={OSM id}&osm={OSM id}` | 참여자 토큰 | Nominatim `/lookup`으로 OpenStreetMap 태그를 받는다. 1~50곳이고, 같은 id는 하나로 묻는다 |
| `GET /api/places/world/nearest-station?lat={위도}&lng={경도}` | 참여자 토큰 | 해외 숙소에서 가장 가까운 철도역, 직선 거리, 걷는 시간 (Photon `/reverse`의 `railway=station`·`halt`). 응답은 국내의 가까운 역과 같다 |

| 응답 | 모양 |
| --- | --- |
| 해외 장소 검색 | `{ "places": [ 해외 장소 ] }` |
| 해외 장소 | `{ "osmId", "name", "category", "address", "lat", "lng", "countryCode" }`. `osmId`는 `node/123`, `way/123`, `relation/123` 꼴이다. `category`는 OSM 태그를 옮긴 한국어 이름이고 모르면 `null`이다 |
| 해외 주소 찾기 | `{ "address" }`. 주소가 없으면 그 자리의 이름, 그것도 없으면 `null`이다 |
| 해외 장소 정보 | `{ "places": [ { "osmId", "openingHours", "phone", "website" } ] }`. 보낸 차례대로 온다. `openingHours`는 OSM `opening_hours` 태그 그대로다. `phone`은 `phone`이나 `contact:phone`, `website`는 `website`나 `contact:website`이고 http(s) 주소만 준다. 없는 장소와 태그는 `null`이다 |

- **입력 규칙:** 장소 검색과 같다. `query`는 앞뒤 공백을 지우고 1~100자다.
- 결과는 영어 이름(`lang=en`)으로 받는다. 없으면 현지 이름이다. OSM id, 좌표, 이름이 없는 결과는 뺀다.
- 한국어 검색은 `query`에 한글이 없으면 400 `VALIDATION`이다. Nominatim에 `accept-language=ko`로 묻고, 가까운 자리가 있으면 그 둘레를 `viewbox`로 보낸다.
- 한국어 검색은 공개 서버 정책 때문에 서버 전체에서 1초에 한 번까지만 Nominatim을 부른다. 차례를 4초보다 오래 기다려야 하면 503 `WORLD_SEARCH_BUSY`다.
- 같은 한국어 검색은 하루 동안 서버 메모리의 결과로 답한다. 옮긴 결과만 1,000개까지 두고, DB와 로그에는 두지 않는다.
- 장소 정보는 한국어 검색과 같은 차례를 나눠 쓴다. 서버 전체에서 1초에 한 번이다. 차례를 4초보다 오래 기다려야 하면 503 `PLACE_DETAILS_BUSY`다.
- 장소 정보는 OSM id마다 하루 동안 서버 메모리에 둔다. 5,000곳까지이고 없는 장소도 둔다. 실패는 두지 않는다. 화면은 여행 문서에 쓰지 않는다.
- 편집과 보기 권한 모두 부를 수 있다. 토큰의 여행은 보지 않는다.
- `PHOTON_URL`이 비어 있으면 Photon을 부르지 않고 502 `WORLD_SEARCH_UNAVAILABLE`이다. 가까운 역도 같다. `NOMINATIM_URL`이 비어 있으면 한국어 검색만 같고, 장소 정보는 502 `PLACE_DETAILS_UNAVAILABLE`이다.
- 해외 가까운 역은 숙소 좌표를 소수 넷째 자리(약 11m)로 반올림해 Photon에 묻는다. 반경 5km 안의 역 가운데 직선 거리가 가장 짧은 곳이다. 이름은 영어나 현지 이름이다. 거리와 걷는 시간은 국내와 같은 식이다.
- 해외 가까운 역은 서버 전체에서 0.5초에 한 번까지 Photon을 부른다. 차례를 3초보다 오래 기다려야 하면 503 `WORLD_STATION_BUSY`다. 같은 자리는 일주일 동안 서버 메모리의 결과로 답한다. 역 이름과 좌표만 2,000개까지 둔다.

| 상태 | `code` | 언제 |
| --- | --- | --- |
| 400 | `VALIDATION` | 입력 규칙에 어긋날 때 |
| 401 | `UNAUTHORIZED` | 토큰이 없거나 틀릴 때 |
| 502 | `WORLD_SEARCH_UNAVAILABLE` | 해외 검색이 꺼져 있을 때, Photon이 실패하거나 3초 안에 답하지 않을 때, 약속과 다른 응답일 때. 한국어 검색은 Nominatim이 실패하거나 5초 안에 답하지 않을 때 |
| 503 | `WORLD_SEARCH_BUSY` | 한국어 검색의 차례가 4초보다 많이 밀렸을 때. Nominatim을 부르지 않았다 |
| 502 | `PLACE_DETAILS_UNAVAILABLE` | 장소 정보가 꺼져 있을 때, Nominatim이 실패하거나 5초 안에 답하지 않을 때, 약속과 다른 응답일 때 |
| 503 | `PLACE_DETAILS_BUSY` | 장소 정보의 차례가 4초보다 많이 밀렸을 때. Nominatim을 부르지 않았다 |
| 503 | `WORLD_STATION_BUSY` | 해외 가까운 역의 차례가 3초보다 많이 밀렸을 때. Photon을 부르지 않았다 |

### M4: 후보 모으기, 가까운 역

| 요청 | 인증 | 하는 일 |
| --- | --- | --- |
| `POST /api/trips/{id}/candidates/preview` | 참여자 토큰(편집) | 붙여 넣은 글을 줄마다 나눠 후보 카드로 돌려준다. 링크는 제목·설명·사진을 읽는다. 저장하지 않는다 |
| `GET /api/places/nearest-station?lat={위도}&lng={경도}` | 참여자 토큰 | 좌표에서 가장 가까운 지하철역, 직선 거리, 걷는 시간 (카카오 카테고리 검색). 해외 여행은 '해외 장소'의 `/world/nearest-station`이다 |

| 이름 | 모양 |
| --- | --- |
| 후보 미리보기 요청 | `{ "text" }` |
| 후보 미리보기 응답 | `{ "candidates": [ 후보 ] }`. 붙여 넣은 순서대로다 |
| 후보 | `{ "kind", "line", "name", "url", "kakaoPlaceId", "status", "title", "description", "imageUrl" }` |
| 가까운 역 | `{ "name", "distance", "walkMinutes" }`. 반경 5km 안에 역이 없으면 셋 다 `null`이다 |

후보의 `kind`마다 채우는 필드가 다르다. 나머지 필드는 `null`이다.

| `kind` | 뜻 | 채우는 필드 |
| --- | --- | --- |
| `NAME` | 장소 이름 줄 | `line`, `name` |
| `LINK` | 읽으려 한 링크 | `line`, `url`, `status`. `status`가 `OK`면 `title`, `description`, `imageUrl` |
| `KAKAO_MAP` | 카카오맵 링크. 읽지 않는다 | `line`, `url`, `kakaoPlaceId`. 짧은 링크(`kko.to`)는 `kakaoPlaceId`가 `null`이다 |

| `status` | 뜻 |
| --- | --- |
| `OK` | 읽었다. 페이지에 없으면 제목·설명·사진이 `null`이다 |
| `FAILED` | 3초 안에 못 읽었거나, 2xx가 아니거나, HTML이 아니거나, 링크 모양이 잘못됐다. 링크만 남긴다 |
| `BLOCKED` | 링크나 리다이렉트한 곳이 내부망 주소로 풀려 연결하지 않았다 |

- **줄 나누기:** 앞뒤 공백을 지우고 빈 줄은 건너뛴다. 줄에 `http://`나 `https://`로 시작하는 낱말이 있으면 링크 줄이고, 링크마다 후보 하나가 된다. 링크 옆의 글은 `line`에만 남는다.
- **이름 줄:** 링크가 없는 줄이다. 앞의 목록 표시(`-`, `*`, `•`, `1.`, `1)`)를 떼어 `name`에 넣는다.
- **겹침:** 같은 링크나 같은 이름이 다시 나오면 처음 것만 남긴다. 카카오 장소 id로 거르는 "이미 있음"은 화면이 한다.
- **`line`:** 후보가 나온 줄이다. 카카오 핀의 검색어로 쓸 수 있다([결정 0007](decisions/0007-kakao-place-store-id-only.md)).
- **`url`:** 붙여 넣은 그대로다. 문장 끝의 마침표·쉼표와 짝이 없는 닫는 괄호만 뗐다.
- **위치 찾기:** 이 응답에는 카카오 검색 결과가 없다. 화면이 `name`이나 `title`로 `GET /api/places/search`를 따로 부른다([결정 0022](decisions/0022-link-preview-db-cache-and-separate-place-search.md)).
- **입력 규칙:** `text`는 1~10,000자다. 링크와 이름을 합쳐 1~20개다.
- **권한:** 토큰의 여행이 `{id}`여야 하고, 편집 권한이어야 한다.
- **가까운 역:** `distance`는 좌표에서 역까지 직선 거리(m, 정수)다. `walkMinutes`는 `⌈distance × 1.3 ÷ 67⌉`이고 가장 짧아도 1분이다. 67m/분은 시속 4km, 1.3은 길이 굽는 정도다([결정 0023](decisions/0023-nearest-station-radius-and-walk-time.md)).
- 가까운 역은 카카오 응답이라 저장하지 않는다. 화면은 비교표를 열 때 숙소마다 부른다. 편집과 보기 권한 모두 부를 수 있다.
- 위도와 경도의 규칙은 M3의 주소 찾기와 같다.

| 상태 | `code` | 언제 |
| --- | --- | --- |
| 400 | `VALIDATION` | 입력 규칙에 어긋날 때, 요청 본문을 읽을 수 없을 때 |
| 401 | `UNAUTHORIZED` | 토큰이 없거나 틀릴 때 |
| 403 | `FORBIDDEN` | 후보 미리보기에서 토큰의 여행이 다르거나 보기 권한일 때 |
| 404 | `NOT_FOUND` | 후보 미리보기 경로의 여행 id가 UUID가 아닐 때 |
| 502 | `KAKAO_UNAVAILABLE` | 가까운 역에서 카카오가 실패하거나 3초 안에 답하지 않을 때 |

링크 하나를 못 읽은 것은 오류가 아니다. 응답은 200이고 그 후보의 `status`가 `FAILED`나 `BLOCKED`다.

### M5: 사진

정한 내용은 [결정 0034](decisions/0034-photo-upload-through-api-rustfs.md)에 있다. 아래 '사진'도 본다.

| 요청 | 인증 | 하는 일 |
| --- | --- | --- |
| `POST /api/trips/{id}/photos` | 참여자 토큰(편집) | 사진을 올린다. 본문은 사진 바이트 그대로다(multipart가 아니다). 201 |
| `GET /api/trips/{id}/photos/{photoId}` | 참여자 토큰 | 사진 파일. 편집과 보기 권한 모두 된다 |

| 이름 | 모양 |
| --- | --- |
| 사진 올리기 응답 | `{ "id", "url", "size", "tripUsage", "tripQuota" }`. `Location`도 `url`이다 |
| `url` | `/api/trips/{여행 id}/photos/{사진 id}`. 핀 페이지의 사진 블록에 이 값을 쓴다 |
| `size`, `tripUsage`, `tripQuota` | 바이트. 이 사진의 크기, 넣은 뒤 여행에 올린 사진의 합, 여행의 상한 |
| 사진 받기 응답 | 사진 바이트. `Content-Type`은 올릴 때 정한 형식이다. `Cache-Control: private, max-age=31536000, immutable` |

- **형식:** 요청의 `Content-Type`을 믿지 않고 파일 앞 바이트로 정한다. JPEG, PNG, WebP만 받는다. 화면은 늘 JPEG로 보낸다.
- **크기:** 한 장 5MB, 여행 하나 500MB까지다(`tripcanvas.photos.max-size`, `trip-quota`). 사진 블록을 지워도 합은 줄지 않는다.
- **전체 상한:** 모든 여행의 사진을 합쳐 10GB까지다(`PHOTO_TOTAL_QUOTA`). 지운 여행의 사진도 파일을 지울 때까지 센다([결정 0053](decisions/0053-photo-streaming-and-total-limits.md)).
- **권한:** 토큰의 여행이 `{id}`여야 한다. 올리기는 편집 권한이어야 한다. 사진은 올린 여행에만 있다. 다른 여행 경로로 물으면 404다.

| 상태 | `code` | 언제 |
| --- | --- | --- |
| 400 | `VALIDATION` | 본문이 비었을 때 |
| 401 | `UNAUTHORIZED` | 토큰이 없거나 틀릴 때 |
| 403 | `FORBIDDEN` | 토큰의 여행이 다를 때, 보기 권한으로 올릴 때 |
| 404 | `NOT_FOUND` | 여행이나 사진이 없을 때, 올리는 사이 여행이 지워졌을 때, 경로의 id가 UUID가 아닐 때 |
| 409 | `PHOTO_QUOTA_EXCEEDED` | 올리면 여행의 사진 용량 상한을 넘을 때 |
| 409 | `PHOTO_STORAGE_FULL` | 올리면 모든 여행의 사진을 합친 상한을 넘을 때. 여행의 용량이 남아 있어도 그렇다 |
| 413 | `PHOTO_TOO_LARGE` | 한 장이 5MB를 넘을 때 |
| 415 | `UNSUPPORTED_PHOTO` | JPEG, PNG, WebP가 아닐 때 |
| 502 | `STORAGE_UNAVAILABLE` | 파일 저장소가 실패하거나 답하지 않을 때, 저장소 값(`S3_*`)이 비었을 때 |

### 2단계: 여행 기록

여행의 일정과 고른 사진을 로그인 없이 보는 링크로 나눈다. 정한 내용은 [결정 0082](decisions/0082-trip-recap-saved-summary-link.md)에 있다.

| 요청 | 인증 | 하는 일 |
| --- | --- | --- |
| `GET /api/trips/{id}/recap` | 세션(만든 사람) | 링크 상태. 꺼져 있으면 `token`과 `updatedAt`이 `null`이다 |
| `PUT /api/trips/{id}/recap` | 세션(만든 사람) + CSRF | 기록을 올린다. 꺼져 있으면 새 토큰으로 켜고, 켜져 있으면 토큰은 두고 내용과 사진만 바꾼다. 링크 상태를 돌려준다 |
| `DELETE /api/trips/{id}/recap` | 세션(만든 사람) + CSRF | 링크를 끈다. 기록과 사진 줄을 지운다. 204 |
| `GET /api/recaps/{token}` | 없음 | 기록 한 장 |
| `GET /api/recaps/{token}/photos/{photoId}` | 없음 | 기록에 고른 사진 파일 |

| 이름 | 모양 |
| --- | --- |
| 링크 상태 | `{ "token", "updatedAt", "photoIds" }` |
| 올리는 기록 | `{ "days": [Day], "people": [이름] 또는 null }`. Day는 1~30개, 이름은 10개·30자까지 |
| Day | `{ "number", "stops": [간 곳], "night": 묵은 곳 또는 null }`. 번호는 여행 기간 안이고 겹치지 않는다. 간 곳은 Day마다 60곳, 모두 300곳까지 |
| 간 곳 | `{ "name", "visit", "memo", "kakaoPlaceId", "lat", "lng", "photoIds" }`. 이름 100자, 방문 시각 20자, 메모 500자까지. `kakaoPlaceId`는 숫자만이다. 위치는 둘 다 있거나 둘 다 없다 |
| 묵은 곳 | `{ "name", "kakaoPlaceId", "lat", "lng" }` |
| 기록 한 장 | `{ "title", "startDate", "endDate", "region", "country", "days", "people", "updatedAt" }`. 제목, 기간, 나라, 지역은 지금 여행의 값이다 |

- **사진:** `photoIds`는 이 여행에 올린 사진이어야 한다. 기록 전체에서 서로 다른 사진 12장까지다. 공개 사진 주소는 고른 사진만 내준다.
- **모르는 필드:** 저장하지 않고 버린다.
- **토큰:** 무작위 43자다. 화면은 `{주소}/recap/{토큰}`으로 링크를 만든다. 꼴이 틀리거나, 없거나, 끈 토큰은 모두 404다.
- **공개 응답의 머리글:** `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow, noarchive`. 사진은 사진 받기와 같은 `Content-Security-Policy: default-src 'none'; sandbox`도 붙는다.
- **카카오 값:** 기록에 카카오에서 받은 이름과 좌표는 없다. 좌표는 사람이 찍은 직접 핀의 것만 있다([결정 0007](decisions/0007-kakao-place-store-id-only.md)).

| 상태 | `code` | 언제 |
| --- | --- | --- |
| 400 | `VALIDATION` | 기록의 모양이 틀릴 때, 다른 여행의 사진을 넣었을 때, 사진이 12장을 넘을 때 |
| 401 | `UNAUTHORIZED` | 세션 요청에 로그인하지 않았을 때 |
| 403 | `FORBIDDEN` | 내가 만든 여행이 아닐 때. CSRF 토큰이 없을 때 |
| 404 | `NOT_FOUND` | 여행이 없을 때. 공개 요청의 토큰이 없거나 꺼졌을 때, 고르지 않은 사진일 때 |
| 429 | `TOO_MANY_REQUESTS` | 한 주소가 많이 불렀을 때('호출 제한') |
| 502 | `STORAGE_UNAVAILABLE` | 사진 저장소가 실패할 때 |

### 2단계: 댓글 알림

화면이 댓글을 쓴 뒤 부탁하면 API 서버가 웹 푸시(VAPID)로 보낸다. 정한 내용은 [결정 0092](decisions/0092-comment-push-asked-by-web-sent-by-api.md)에 있다.

| 요청 | 인증 | 하는 일 |
| --- | --- | --- |
| `GET /api/push/key` | 없음 | 서버의 VAPID 공개 키. `{ "publicKey" }`이고 키가 없으면 `null`이다 |
| `PUT /api/trips/{id}/push-subscription` | 참여자 토큰(편집·보기) | 이 기기의 구독을 이 여행에 적는다. 두 종류가 모두 `false`면 지운다. 204 |
| `POST /api/trips/{id}/comment-notifications` | 참여자 토큰(편집) | 댓글 알림을 부탁한다. 받자마자 202로 답하고 뒤에서 보낸다 |

| 이름 | 모양 |
| --- | --- |
| 구독 | `{ "endpoint", "keys": { "p256dh", "auth" }, "mentions", "comments" }`. `mentions`와 `comments`는 빠뜨리면 400이다. 끌 때는 `keys`가 없어도 되고, 주소의 호스트를 보지 않는다 |
| 알림 부탁 | `{ "pinId", "commentId", "place", "text", "mentions": [참여자 id], "followers": [참여자 id] }` |
| 푸시 내용 | `{ "v": 1, "kind", "tripId", "pinId", "commentId", "trip", "sender", "place", "title", "body", "at" }`. `kind`는 `mention`이나 `comment`다. 기기만 풀 수 있게 aes128gcm으로 암호화한다 |

- **푸시 주소:** 1,000자까지의 https 주소다. 호스트는 `fcm.googleapis.com`, `updates.push.services.mozilla.com`, `*.push.apple.com`, `*.notify.windows.com`만 받는다(`tripcanvas.push.endpoint-hosts`). 사람이 준 주소로 서버가 요청을 보내서다.
- **기기의 키:** `p256dh`는 P-256 점 65바이트, `auth`는 16바이트의 base64url이어야 한다.
- **구독 수:** 한 참여자는 기기 10대까지다. 넘으면 가장 오래 고치지 않은 줄을 지운다. 같은 기기가 같은 여행에 다른 참여자로 다시 적으면 그 참여자로 바뀐다.
- **알림 부탁:** 핀 id와 댓글 id는 `[0-9A-Za-z_-]` 64자까지다. 장소 이름은 100자, 글은 1,000자, 부른 사람은 10명, 받는 사람은 30명까지다. 빈 장소 이름은 "이름 없는 장소"다. 받는 사람 가운데 참여자 id(UUID) 꼴이 아닌 값은 400 없이 버린다. 화면이 문서에서 읽은 틀린 값 하나로 알림이 모두 막히지 않게 한다.
- **받는 사람:** `mentions`와 `followers` 가운데 그 여행에 지금 있는 참여자만 남기고 보낸 사람을 뺀다. `mentions`에 든 사람이 나를 불렀어요를 켰으면 그것으로 받는다. 아니면 `followers`에 들고 새 댓글을 켰을 때 새 댓글로 받는다. 한 사람은 하나만 받는다.
- **이름:** 보낸 사람과 여행 제목, 글 안 `<@참여자 id>`의 이름은 DB 값으로 API 서버가 채운다. 글은 120자에서 자른다.
- **보낼 때:** `TTL: 86400`, `Urgency: normal`이다. 새 댓글은 장소마다 같은 `Topic`을 붙여 쌓인 것을 하나로 줄인다. 푸시 서비스가 404나 410을 주면 그 주소의 구독을 모든 여행에서 지운다. 다른 실패는 다시 보내지 않는다.
- **저장과 로그:** 장소 이름과 글은 저장하지 않고 로그에 남기지 않는다. 로그에는 푸시 서비스의 호스트와 응답 코드만 남긴다.
- **키:** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`가 둘 다 비면 푸시만 꺼진다. 구독 적기는 503, 알림 부탁은 202로 받고 버린다. 하나만 있거나 짝이 틀리면 서버가 뜨지 않는다.
- 내보내거나 나가면 그 참여자의 구독을 같은 트랜잭션에서 지운다. 여행을 지우거나 탈퇴하면 DB가 지운다.

| 상태 | `code` | 언제 |
| --- | --- | --- |
| 400 | `VALIDATION` | 구독이나 알림 부탁의 모양이 틀릴 때, 받지 않는 푸시 주소일 때 |
| 401 | `UNAUTHORIZED` | 토큰이 없거나 틀릴 때, 내보낸 참여자일 때 |
| 403 | `FORBIDDEN` | 토큰의 여행이 아닐 때. 알림 부탁을 보기 권한으로 부를 때 |
| 404 | `NOT_FOUND` | 여행 id가 UUID가 아닐 때 |
| 429 | `TOO_MANY_REQUESTS` | 알림 부탁을 많이 불렀을 때('호출 제한') |
| 503 | `PUSH_UNAVAILABLE` | 서버에 VAPID 키가 없는데 구독을 켤 때 |

### 2단계: 이동 시간

카카오 길찾기를 대신 부른다. 정한 내용은 [결정 0050](decisions/0050-travel-time-kakao-route-daily-cap.md)에 있다.

| 요청 | 인증 | 하는 일 |
| --- | --- | --- |
| `GET /api/places/travel-time?mode={walk 또는 transit}&fromLat={위도}&fromLng={경도}&toLat={위도}&toLng={경도}` | 참여자 토큰 | 두 자리 사이를 걷거나(`walk`) 대중교통으로(`transit`) 갈 때 걸리는 시간 |

| 이름 | 모양 |
| --- | --- |
| 이동 시간 | `{ "status", "seconds", "meters", "transfers" }` |

| `status` | 뜻 |
| --- | --- |
| `OK` | 길이 있다. `seconds`는 초, `meters`는 길을 따라간 거리(m)다. `transfers`는 갈아타는 횟수이고 걷기면 `null`이다 |
| `NO_ROUTE` | 길이 없다. 너무 멀거나 근처에 길이나 정류장이 없다. 나머지는 `null`이다 |
| `SAME_PLACE` | 두 자리가 같다. 나머지는 `null`이다 |

- 대중교통은 가장 빠른 경로 하나다. 시간이 같으면 덜 갈아타는 것이다. 요금과 경로 모양은 보내지 않는다.
- 가까워도 대중교통은 `NO_ROUTE`일 수 있다. 탈 것이 없을 때다.
- 편집과 보기 권한 모두 부를 수 있다. 토큰의 여행은 보지 않는다. 좌표의 규칙은 M3의 주소 찾기와 같다.
- **하루 상한:** 종류마다 하루 900번까지만 카카오를 부른다(`tripcanvas.routes.daily-limit`). 무료가 하루 1,000건이라서다. 한국 시각 자정에 다시 채워진다. 실패한 호출도 센다. 두 좌표가 똑같으면 부르지 않고 세지 않는다.
- 카카오 응답과 좌표를 저장하거나 캐시하지 않는다([결정 0007](decisions/0007-kakao-place-store-id-only.md)). 화면도 메모리에만 둔다.

| 상태 | `code` | 언제 |
| --- | --- | --- |
| 400 | `VALIDATION` | `mode`나 좌표가 틀릴 때 |
| 401 | `UNAUTHORIZED` | 토큰이 없거나 틀릴 때 |
| 429 | `ROUTE_QUOTA_EXCEEDED` | 그 종류의 하루 상한을 다 썼을 때. `Retry-After`는 없다. 내일 다시 부른다 |
| 429 | `TOO_MANY_REQUESTS` | 한 사람이나 한 주소가 많이 불렀을 때('호출 제한') |
| 502 | `KAKAO_UNAVAILABLE` | 카카오가 실패하거나 3초 안에 답하지 않을 때, 카카오의 한도에 먼저 닿았을 때 |

### 2단계: 가계부 환율

가계부에 원이 아닌 돈을 적을 때 넣을 오늘 기준 환율이다. Frankfurter를 대신 부른다. 정한 내용은 [결정 0094](decisions/0094-ledger-currency-row-rate-krw-settlement.md)에 있다.

| 요청 | 인증 | 하는 일 |
| --- | --- | --- |
| `GET /api/exchange-rates/{currency}` | 참여자 토큰 | 그 통화 1단위가 몇 원인지. Frankfurter의 `GET /v2/rate/{currency}/KRW`를 부른다 |

| 이름 | 모양 |
| --- | --- |
| 환율 | `{ "currency", "rate", "date" }`. `rate`는 1단위(1엔, 1달러)가 몇 원인지이고 0.000001부터 100,000까지다. 지수 표기 없이 준다. `date`는 기준 날짜(`2026-12-21`)다 |

- **입력 규칙:** `currency`는 ISO 4217 세 글자 대문자다. `KRW`는 받지 않는다.
- 편집과 보기 권한 모두 부를 수 있다. 토큰의 여행은 보지 않는다. Frankfurter에는 통화 코드만 보낸다.
- 서버는 받은 값을 통화마다 메모리에 한 시간 둔다(`tripcanvas.exchange-rate.cache-ttl`). 실패와 모르는 통화는 두지 않는다. 환율은 카카오 값이 아니라서 둘 수 있다.
- `EXCHANGE_RATE_URL`이 비어 있으면 Frankfurter를 부르지 않고 502 `EXCHANGE_RATE_UNAVAILABLE`이다.
- 화면은 받은 환율을 문서의 그 줄에 쓴다. 사람이 고칠 수 있다.

| 상태 | `code` | 언제 |
| --- | --- | --- |
| 400 | `VALIDATION` | 통화가 세 글자 대문자가 아니거나 `KRW`일 때 |
| 401 | `UNAUTHORIZED` | 토큰이 없거나 틀릴 때 |
| 404 | `NOT_FOUND` | Frankfurter가 모르는 통화일 때 |
| 429 | `TOO_MANY_REQUESTS` | 한 사람이나 한 주소가 많이 불렀을 때('호출 제한') |
| 502 | `EXCHANGE_RATE_UNAVAILABLE` | 환율 불러오기가 꺼져 있을 때, Frankfurter가 실패하거나 3초 안에 답하지 않을 때, 약속과 다른 응답일 때 |

## 로그인과 권한

1. 여행을 만드는 사람은 카카오로 로그인한다. 로그인 상태는 서버 세션 쿠키로 둔다. 여행을 만들면 만든 사람도 참여자가 되고 편집 권한 토큰을 받는다.
   - 처음 로그인하거나 약관의 판이 바뀌었으면 첫 화면이 동의를 받는다. 동의하기 전에는 여행 만들기 같은 세션 API가 막힌다([결정 0093](decisions/0093-kakao-login-terms-consent-and-welcome.md)).
2. 초대받은 사람은 초대 링크를 열고 닉네임과 색을 고른다. API 서버가 여행 id, 참여자 id, 권한(편집·보기)을 담은 토큰을 발급한다.
   - 전에 들어온 사람은 참여자 목록에서 자기 이름을 고른다. 새 참여자를 만들지 않고 그 참여자의 토큰을 발급한다. 권한은 이번에 연 링크를 따른다([결정 0009](decisions/0009-guest-rejoin-by-picking-name.md)).
3. 브라우저는 이 토큰으로 실시간 서버에 연결한다. 실시간 서버는 토큰의 서명과 DB의 참여자 행을 확인하고, 보기 권한이면 읽기 전용 연결로 받는다. API 서버에는 묻지 않는다.
   - 열 수 있는 문서는 토큰의 여행 문서 `trip:{여행 id}`와 그 여행의 핀 페이지 `page:{여행 id}:{핀 id}`다. 핀 페이지도 보기 권한이면 읽기 전용이다([결정 0028](decisions/0028-pin-page-document-name-and-seed.md)).

4. 만든 사람이 참여자를 내보내거나 여행을 지우면 두 서버가 DB로 그 토큰을 막는다([결정 0036](decisions/0036-invite-settings-remove-and-delete.md)). 참여자가 스스로 나가도 내보낸 것과 같다([결정 0085](decisions/0085-leave-trip-same-as-remove.md)). 만든 사람이 탈퇴하면 그 사람의 여행을 모두 지운 것과 같다([결정 0089](decisions/0089-account-delete-owned-trips-then-unlink.md)).
   - API 서버는 참여자 토큰 요청마다 내보내지 않은 참여자 행이 있는지 본다. 없으면 401이다.
   - API 서버는 같은 트랜잭션에서 PostgreSQL `NOTIFY tripcanvas_access`를 보낸다. payload는 `{여행 id}:{참여자 id}`(내보내기, 나가기, 권한 올리기)나 `{여행 id}`(지우기, 탈퇴)다. 권한 올리기는 보기로만 들어왔던 사람이 편집 링크로 들어온 때다([결정 0103](decisions/0103-participant-role-stored-raise-only.md)).
   - 실시간 서버는 `LISTEN`으로 받아 그 여행의 열린 연결을 다시 보고, 빠진 사람의 문서 연결을 `permission-denied`로 닫는다.
   - 그다음 그 여행 문서의 남은 연결에 상태 없는 메시지 `{"type":"participants"}`를 보낸다. 화면은 받으면 참여자 목록을 다시 받는다. 탭을 닫거나 끊긴 것으로는 보내지 않는다([결정 0091](decisions/0091-color-only-while-in-trip-and-participants-notice.md)).

토큰의 내용, 세션 쿠키, 주소 나누기는 [결정 0014](decisions/0014-session-cookie-and-participant-jwt.md)에 있다.

### 주소

화면, API, 실시간 서버를 한 주소 아래 둔다. 그래서 CORS가 없다.

| 경로 | 가는 곳 | 개발 | 배포 |
| --- | --- | --- | --- |
| `/` | 화면 | Vite 개발 서버(5173) | Nginx가 빌드 결과를 준다 |
| `/api`, `/oauth2`, `/login/oauth2` | API 서버(8080) | Vite 프록시 | Nginx |
| `/realtime` | 실시간 서버(1234), WebSocket | Vite 프록시 | Nginx |

화면의 경로는 `/`(첫 화면과 내 여행 목록), `/trips/{여행 id}`(여행), `/join/{초대 코드}`(입장), `/share`(휴대폰의 공유하기로 받은 링크와 사진을 후보로 넣기), `/demo`(견본 여행), `/recap/{토큰}`(로그인 없이 보는 여행 기록), `/account`(로그인한 사람의 계정과 탈퇴), `/terms`(이용약관), `/privacy`(개인정보 처리방침), `/help`(도움말)다. 세 안내 페이지는 서버를 부르지 않는다([결정 0090](decisions/0090-legal-help-static-pages-config-values.md)). `/demo`는 API 서버와 실시간 서버를 부르지 않는다([결정 0068](decisions/0068-demo-trip-in-browser-memory.md)). `/share`는 설치한 앱이 공유 목록에서 `POST /share`로 보낸다. 서비스 워커가 받아 글과 링크는 `/share?title=...&text=...&url=...`로, 사진은 위치를 읽는 조각만 이 기기에 두고 `/share?photos={id}`로 다시 연다. 서버로는 보내지 않는다. 주소에 공유한 글이 들어 있어서 Nginx가 접근 로그에 남기지 않는다([결정 0039](decisions/0039-web-share-target-without-service-worker.md), [0083](decisions/0083-share-photos-post-share-target.md)). `/recap/{토큰}`은 API 서버가 저장한 요약만 읽고 실시간 서버에 잇지 않는다. Nginx가 접근 로그의 토큰을 가리고, 검색 엔진과 Referer를 막는 머리글을 붙인다([결정 0082](decisions/0082-trip-recap-saved-summary-link.md)). 댓글 알림을 누르면 `/trips/{여행 id}?pin={핀 id}`가 열린다. 화면은 문서를 맞춘 뒤 그 장소의 카드를 열고 `pin`을 주소에서 지운다([결정 0092](decisions/0092-comment-push-asked-by-web-sent-by-api.md)). 다른 경로와 없는 여행은 없는 페이지를 보여 준다.

## 링크 미리보기

서버가 남의 주소를 대신 읽으므로 아래를 지킨다. 정한 이유는 [결정 0022](decisions/0022-link-preview-db-cache-and-separate-place-search.md)에 있다.

- 내부망 주소는 막는다. 리다이렉트를 따라간 뒤의 주소도 다시 확인한다.
  - DNS로 풀린 주소로 판단한다. 풀린 주소 가운데 하나라도 내부망이면 연결하지 않는다.
  - 확인한 주소로 바로 연결한다. HTTP 클라이언트(Apache HttpClient 5)가 연결할 때 쓰는 DNS 해석기에서 확인하므로, 확인과 연결 사이에 DNS 답이 바뀌어도 뚫리지 않는다.
  - 막는 IPv4: 루프백, `0.0.0.0/8`, 사설망, 링크 로컬(`169.254.169.254` 포함), 통신사 NAT(`100.64.0.0/10`), 문서용·시험용·IETF 예약, 멀티캐스트, `240.0.0.0/4`.
  - IPv6는 전역 유니캐스트(`2000::/3`)만 받는다. 그 안에서도 문서용, IETF 예약(Teredo 포함), 6to4는 막는다. `::1`, 고유 로컬, 링크 로컬, IPv4를 품은 주소는 `2000::/3` 밖이라 막힌다.
  - 리다이렉트는 5번까지, http·https만 따라간다. 카카오맵으로 가면 따라가지 않고 `KAKAO_MAP`으로 돌려준다.
  - 사용자 정보가 든 링크(`user@host`)는 읽지 않는다. 프록시, 쿠키, 인증, 자동 재시도를 쓰지 않는다.
- 3초 안에 못 읽으면 실패로 보고 링크만 남긴다. 읽기를 막는 사이트도 있다.
  - 3초는 요청을 받은 때부터다. DNS, 연결, 리다이렉트, 본문을 모두 포함한다. 링크들은 한꺼번에 읽는다.
  - HTML(`text/html`, `application/xhtml+xml`)만 읽고, 본문은 앞 1MiB까지만 받는다.
- 같은 링크는 하루 동안 저장해 두고 다시 읽지 않는다.
  - `link_preview` 테이블에 둔다. 키는 스킴과 호스트를 소문자로, 기본 포트와 조각(#)을 뺀 주소다.
  - 읽기에 성공한 링크만 넣는다. 실패와 차단은 넣지 않아 다음에 다시 읽는다.
  - 하루가 지난 행은 쓰지 않고, API 서버가 한 시간마다 지운다.
- 제목·설명·사진은 Open Graph(`og:title`, `og:description`, `og:image`)를 먼저 본다. 없으면 트위터 카드, `<title>`, `<meta name="description">`을 본다. 제목은 200자, 설명은 300자에서 자른다.
- 미리보기 사진은 원본 주소만 저장하고 우리 저장소에 복사하지 않는다. 상대 주소는 마지막으로 받은 페이지 기준의 절대 주소로 바꾼다.
- 카카오맵 링크(place.map.kakao.com, map.kakao.com, kko.to)는 읽지 않는다. 카카오가 수집을 막는다. 링크와 그 안의 장소 id만 남긴다([결정 0007](decisions/0007-kakao-place-store-id-only.md)).

## 사진

정한 이유는 [결정 0034](decisions/0034-photo-upload-through-api-rustfs.md)와 [결정 0053](decisions/0053-photo-streaming-and-total-limits.md)에 있다.

- 브라우저가 긴 변 2000px JPEG로 다시 만들어 API 서버에 올린다. 다시 만들면 EXIF(찍은 위치)가 빠진다.
- API 서버가 권한, 형식, 크기, 여행의 용량, 저장소 전체의 용량을 확인하고 파일 저장소(S3 호환)에 넣는다. 저장소는 바깥에 열지 않는다.
- API 서버는 사진을 통째로 메모리에 올리지 않는다. 올릴 때는 임시 파일로 받아 저장소로 보내고, 볼 때는 저장소에서 읽는 대로 내준다.
- 핀 페이지의 사진 블록에는 사진 주소(`/api/trips/{여행 id}/photos/{사진 id}`)만 들어간다.
- 볼 때는 화면이 참여자 토큰을 실어 받고 blob 주소로 그린다. 보기 권한도 본다. 여행 밖 사람은 주소를 알아도 볼 수 없다.
- 파일은 저장소의 `trips/{여행 id}/` 아래에 있고, 크기와 올린 사람은 PostgreSQL `photo` 테이블에 있다.
- **여행을 지우면 사진 파일도 지운다**([결정 0042](decisions/0042-trip-photo-cleanup-and-backup.md)).
  - 여행을 지우는 트랜잭션이 `trip_photo_cleanup`에 한 줄을 적는다. 저장소가 꺼져 있어도 여행은 지워진다.
  - API 서버가 10분마다 때가 된 여행의 `trips/{여행 id}/` 아래를 지우고 줄을 없앤다. 실패하면 줄이 남아 다시 한다.
  - 여행을 지운 뒤 1시간을 기다린다. 지우기와 겹쳐 늦게 들어온 파일까지 지우고, 백업이 사진을 다 받게 한다.
- 핀 페이지에서 뺀 사진은 지우지 않는다. 되돌리면 같은 주소로 돌아온다(결정 0034).
- 여행 기록에 고른 사진만 로그인 없이 볼 수 있다(`/api/recaps/{토큰}/photos/{사진 id}`). 링크를 끄면 바로 막힌다([결정 0082](decisions/0082-trip-recap-saved-summary-link.md)).

## 배포

- 항상 켜져 있는 서버 한 대에 Spring Boot, Hocuspocus, PostgreSQL, 사진 저장소(RustFS), Nginx를 Docker Compose로 함께 올린다(`infra/compose.prod.yml`).
- 서버리스(Vercel 등)는 WebSocket 연결을 계속 물고 있지 못해 쓰지 않는다.
- 서버 준비, 첫 배포, 인증서, 백업과 복구, 모니터링 보는 법은 [infra/README.md](../infra/README.md)에 있다.

| 부분 | 어떻게 | 결정 |
| --- | --- | --- |
| 맨 앞 | 화면 이미지의 Nginx 하나가 80·443을 받는다. 빌드 결과를 내주고 위 '주소' 표대로 넘긴다 | [0031](decisions/0031-nginx-certbot-ghcr-ssh-deploy.md) |
| HTTPS | certbot이 Let's Encrypt에서 webroot로 받고 12시간마다 갱신을 시도한다. 로컬과 CI는 자체 서명이다 | [0031](decisions/0031-nginx-certbot-ghcr-ssh-deploy.md) |
| 프록시 뒤 주소 | Nginx가 `Host`, `X-Forwarded-Host`, `X-Forwarded-Proto`를 넘기고 API 서버가 `forward-headers-strategy=framework`로 읽는다. 로그인 Redirect URI가 `https://{도메인}/...`이 된다 | [0031](decisions/0031-nginx-certbot-ghcr-ssh-deploy.md) |
| 접속한 주소 | Nginx가 `X-Forwarded-For`를 접속한 IP로 덮어쓰고, API 서버가 그것으로 호출을 센다. `Forwarded` 머리글은 읽지 않는다 | [0045](decisions/0045-api-rate-limit-in-memory.md) |
| 실시간 연결 | 다른 사이트의 화면(`Origin`)은 403으로 거절한다. 소켓 수, 메시지 크기와 속도, 접속 상태의 크기와 수에 상한이 있다. 한 주소는 200개까지 연다 | [0051](decisions/0051-realtime-limits-origin-and-log-masking.md) |
| 빌드·배포 | `main`에 들어오면 GitHub Actions가 이미지 셋을 GHCR에 올리고 SSH로 서버의 `deploy.sh`를 부른다 | [0031](decisions/0031-nginx-certbot-ghcr-ssh-deploy.md) |
| 지표·로그 | Prometheus(Actuator, postgres-exporter), Loki(Alloy가 컨테이너 로그를 모음), Grafana. 서버 안에만 열고 SSH 터널로 본다. 문제가 생기면 Discord로 알린다. 서버가 통째로 멈추면 바깥 감시 서비스가 알린다 | [0030](decisions/0030-monitoring-inside-server-only.md), [0044](decisions/0044-grafana-alerts-to-discord-webhook.md), [0054](decisions/0054-csp-config-redeploy-and-heartbeat.md) |
| 로그에 남기지 않는 것 | 초대 코드, API 주소의 `?` 뒤(검색어, 좌표, 로그인 코드), 공유받은 글. Nginx가 가리거나 남기지 않는다 | [0051](decisions/0051-realtime-limits-origin-and-log-masking.md) |
| 백업 | 매일 `pg_dump`를 뜨고, 그 덤프에 든 사진 중 새것만 S3 API로 받는다. 서버에 14일 둔다 | [0032](decisions/0032-daily-pg-dump-on-server.md), [0042](decisions/0042-trip-photo-cleanup-and-backup.md) |

- 바깥에 여는 포트는 80과 443뿐이다. API 서버의 Actuator는 관리 포트(8081)로 떼고 Nginx가 넘기지 않는다.
- DB, 사진 저장소, 모니터링은 바깥으로 나가지 못하는 Docker 네트워크에 둔다.
- 링크 미리보기의 내부망 차단은 Docker 안에서도 그대로 맞는다. 컨테이너 이름(`postgres`, `api` 등)은 사설망 주소로 풀려 막힌다. CI의 `infra/smoke-test.sh`가 이것을 확인한다.
