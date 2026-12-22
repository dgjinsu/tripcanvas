# 트립캔버스

여럿이 한 지도에 동시에 들어와 장소를 모으고, 투표로 정하고, 날짜별 동선까지 같이 짜는 여행 계획 웹 서비스. 혼자 만드는 포트폴리오 프로젝트다. 지금은 세 서버의 뼈대만 있고 기능 코드는 없다.

## 먼저 읽을 문서

| 하려는 일 | 읽을 문서 |
| --- | --- |
| 기능을 만든다 | `docs/product.md`에서 해당 F-xx |
| 핀, 동선, 투표, 커서 등 Yjs 문서를 건드린다 | `docs/realtime.md` 전체 |
| 서버, DB, API를 건드린다 | `docs/architecture.md` |
| 화면을 만든다 | `docs/mockups/design-rules.md`와 아티팩트 「트립캔버스 화면 시안」의 해당 화면 |
| 무엇을 먼저 할지 정한다 | `docs/plan.md` |

## 폴더

```
web/        화면. React + TypeScript + Vite, 카카오맵 JS SDK, Yjs, BlockNote
api/        API 서버. Spring Boot + JPA
realtime/   실시간 서버. Hocuspocus (Node)
infra/      Docker Compose, Nginx
docs/       문서
```

`web/`, `realtime/`, `api/`에는 폴더마다 `CLAUDE.md`가 있다. 그 폴더의 명령, 환경 변수, 규칙은 거기에 적는다. `infra/`는 `infra/README.md`에 적는다.

## 명령

Node 24와 npm, JDK 21, Docker를 쓴다. 환경 변수는 루트 `.env` 하나에 둔다. `.env.example`을 복사해 만든다.

| 하는 일 | 명령 | 어디서 |
| --- | --- | --- |
| DB와 사진 저장소 띄우기 | `docker compose --env-file .env -f infra/docker-compose.yml up -d` | 루트 |
| API 서버 띄우기 (http://localhost:8080) | `./gradlew bootRun` | `api/` |
| API 빌드와 테스트 | `./gradlew build` | `api/` |
| 실시간 서버 띄우기 (ws://localhost:1234) | `npm ci` 뒤 `npm run dev` | `realtime/` |
| 화면 띄우기 (http://localhost:5173) | `npm ci` 뒤 `npm run dev` | `web/` |
| 화면·실시간 서버 검사 | `npm run lint`, `npm test`, `npm run build` | `web/`, `realtime/` |
| 브라우저 E2E 세 장면 (서버를 모두 띄우고 끝나면 치운다) | `npm run e2e`. 처음에는 `web/CLAUDE.md`의 'E2E' | `web/` |
| 운영 구성을 로컬에서 돌려 보기 (https://localhost:8443) | `infra/README.md`의 '운영 구성을 로컬에서 돌려 보기' | 루트 |

- Windows PowerShell에서는 `./gradlew` 대신 `.\gradlew.bat`을 쓴다.
- API 테스트는 Testcontainers로 PostgreSQL을 띄운다. Docker가 켜져 있어야 한다.
- DB 내리기와 초기화, 운영 서버 준비와 배포는 `infra/README.md`에 있다.
- CI는 PR이 건드린 폴더의 검사만 돌린다(`.github/workflows/`). E2E는 `web/`, `api/`, `realtime/` 중 하나라도 바뀌면 돈다.

## 어기면 안 되는 규칙

- **같이 고치는 데이터는 Yjs 문서에 바로 쓴다.** 핀, 동선, 투표, 확정을 API 서버로 보내지 않는다. API 서버는 로그인, 여행·초대 관리, 카카오 검색 대행, 링크 미리보기처럼 바깥과 통하는 일만 한다.
- **한 사실은 한 키에만 쓴다.** 투표 키는 `{핀 id}:{참여자 id}`다. 숙소 확정은 `lodging` 맵으로만 판단하고, 탈락과 동선 속 숙소는 계산한다.
- **맵 안에 "없으면 만들기"로 중첩 맵을 넣지 않는다.** 동시에 만들면 한쪽이 사라진다.
- **순서는 Yjs 배열이 아니라 순서 키로 정한다.**
- **커서는 화면 픽셀이 아니라 위도·경도로 보낸다.**
- **드래그 중 위치, 커서, 보는 영역은 접속 상태(awareness)로만 보낸다.** 손을 뗄 때 한 번만 문서에 쓴다.
- **카카오 REST 키를 브라우저에 두지 않는다.**
- **링크 미리보기는 내부망 주소를 막는다.**

## 범위

MVP는 F-01 ~ F-13이다. 아래는 2단계 이후라서 요청받지 않으면 만들지 않는다.

- 구간 이동 시간, 하루 시간표, 동선 정리 제안. MVP는 직선 거리만 보여 준다.
- 대화·블로그 글에서 AI로 장소 뽑기. MVP는 링크와 장소 이름 목록 붙여넣기까지다.
- 따라가기, 커서 채팅, 댓글, 오늘 모드, 가계부, 오프라인 보기, 내보내기.

시안 아티팩트에는 이 기능들도 그려져 있다. 화면 이름에 단계가 붙어 있다. 시안과 문서가 다르면 문서를 따른다.

## 용어

- 화면 글은 "투표", "표"로 쓴다. "좋아요"라고 쓰지 않는다.
- 지도에서 채운 색은 Day를 뜻한다. 카테고리는 아이콘으로 구분한다.
- 핀 상태는 후보와 확정 두 가지다. 탈락은 숙소에서만 계산해서 보여 준다.
- "1·2·3단계"는 제품 범위, "M1 ~ M6"은 MVP 안의 개발 순서다.
- 코드 이름은 `docs/product.md`의 용어 표를 따른다.

## 작업 방식

자세한 내용은 `docs/workflow.md`에 있다.

1. `main`에 직접 커밋하지 않는다. 브랜치 이름은 `feat/F-03-place-search` 형식이다.
2. 커밋 메시지는 `feat(web): 장소 검색 결과 목록`처럼 Conventional Commits 종류에 한국어 설명을 쓴다.
3. Yjs 문서 구조를 바꾸거나 여러 폴더를 건드리면 계획을 먼저 세워 확인받는다.
4. Yjs 로직은 화면과 분리한 순수 함수로 두고, 문서 두 개로 동시 편집을 흉내 내는 단위 테스트를 쓴다.
5. 실시간 기능은 브라우저 창 두 개로 직접 확인한다.
6. Yjs 문서를 읽고 쓰는 코드를 건드렸으면 `realtime-reviewer` 에이전트로 검토한다.
7. 구현이 문서와 달라지면 같은 PR에서 문서를 고친다. 새 결정은 `docs/decisions/`에 남긴다.

M1(커서 동기화 데모)은 실험이라 `spike/cursor-sync` 브랜치에서 테스트 없이 진행한다.

## 문서 쓰는 말투

문서와 화면 글은 쉬운 한국어로, 문서는 "~다"로 끝낸다. 한 문장에 한 가지만 쓴다.
