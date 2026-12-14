# web/

화면이다. React + TypeScript + Vite로 만든 한 페이지 앱이다. 로그인, 내 여행 목록, 여행 만들기, 초대 입장, 여행 화면(지도 없음)이 있다. 여행 문서는 Hocuspocus와 IndexedDB에 연결만 하고 아직 내용을 읽거나 쓰지 않는다. 카카오맵과 BlockNote는 그 기능을 만들 때 의존성과 함께 넣는다.

## 명령

이 폴더에서 실행한다. Node 24와 npm을 쓴다(`.nvmrc`).

| 명령 | 하는 일 |
| --- | --- |
| `npm ci` | 의존성 설치 |
| `npm run dev` | 개발 서버. http://localhost:5173 |
| `npm run build` | 타입 검사 후 `dist/`로 빌드 |
| `npm run preview` | 빌드 결과를 띄워 보기 |
| `npm test` | Vitest 한 번 실행 |
| `npm run lint` | ESLint와 Prettier 검사 |
| `npm run format` | Prettier로 고치기 |
| `npm run typecheck` | 타입 검사만 |

## 개발 서버와 다른 서버

- 화면은 반드시 http://localhost:5173으로 연다. 카카오 로그인 리다이렉트가 이 주소로 돌아온다(결정 0014).
- 개발 서버가 나머지를 넘긴다(`vite.config.ts`의 `server.proxy`).

  | 경로 | 가는 곳 |
  | --- | --- |
  | `/api`, `/oauth2`, `/login/oauth2` | API 서버 http://localhost:8080. `Host`를 바꾸지 않는다(`changeOrigin: false`) |
  | `/realtime` | 실시간 서버 ws://localhost:1234. 경로를 바꾸지 않는다 |

- 실시간 서버 포트는 루트 `.env`의 `REALTIME_PORT`를 따른다. 비어 있으면 1234다.
- API 서버가 꺼져 있으면 프록시가 502를 돌려준다. 화면은 "서버에 연결하지 못했어요"를 보여 준다.
- 실시간 서버가 꺼져 있으면 여행 화면이 "연결이 끊겼어요"를 보여 주고 계속 다시 연결한다.

## 환경 변수

- 루트 `.env`를 읽는다(`vite.config.ts`의 `envDir`). 이 폴더에 `.env`를 따로 두지 않는다.
- 브라우저 코드에는 `VITE_`로 시작하는 값만 들어간다. 빌드 결과에 그대로 박히므로 비밀 값에 `VITE_`를 붙이지 않는다.
- 새 변수는 루트 `.env.example` 끝의 `# --- 화면 ---` 구역에 넣는다. 구역이 없으면 만든다.

## 폴더

```
src/
  main.tsx        시작점. BrowserRouter를 둔다
  App.tsx         화면 경로: /, /trips/:tripId, /join/:code
  pages/          화면. 상태와 API 호출을 묶는다
  components/     여러 화면이 같이 쓰는 조각(머리줄, 아바타, 알림, 카카오 버튼)
  api/            API 호출 도우미(client.ts), 엔드포인트와 응답 모양(endpoints.ts), 오류 코드 → 안내 문구
  auth/           참여자 토큰 읽기, localStorage 키, 여행에 들어갈 토큰 찾기
  trip/           기간 → Day 목록과 날짜 글, 입력 규칙, 참여자 색, 주소 만들기
  realtime/       여행 문서를 Hocuspocus와 IndexedDB에 잇는 코드와 훅
  text/           한국어 조사 맞추기
  collab/         Yjs 문서를 읽고 쓰는 순수 함수. 화면 코드는 여기 넣지 않는다
  test/           테스트 도우미(가짜 fetch, 가짜 연결, 토큰 만들기)
  *.test.ts(x)    테스트. 소스 옆에 둔다
```

- `api/`, `auth/`, `trip/`, `text/`는 React를 가져오지 않는 순수 함수다. 화면에서 쓸 계산은 여기에 두고 테스트한다.
- `.tsx` 파일은 컴포넌트만 내보낸다(`react-refresh/only-export-components`). 함수와 상수는 `.ts`에 둔다.

## API와 토큰

- API는 `src/api/endpoints.ts`의 함수로만 부른다. 경로와 응답 모양은 `docs/architecture.md`의 'API'를 따른다.
- 세션으로 보내는 `POST`에는 `XSRF-TOKEN` 쿠키 값을 `X-XSRF-TOKEN`에 담는다. 쿠키가 없으면 먼저 `GET /api/me`를 불러 심는다.
- 참여자 API에는 `Authorization: Bearer {토큰}`을 붙인다.
- 실패하면 `ApiError`를 던진다. `status`와 ProblemDetail의 `code`로 나누고, 화면 글은 `errorMessage(error, 상황)`로 만든다. 서버에 닿지 못하면 `status`가 0이다.
- 참여자 토큰은 `tripcanvas.token.{여행 id}`, 초대로 들어올 때 쓴 코드는 `tripcanvas.invite.{여행 id}`에 둔다. 서명은 확인하지 않고 내용만 읽는다.
- 토큰이 만료 1분 전이면 만료로 본다.
- 여행 화면은 토큰이 없거나 만료되면 이 순서로 찾는다(`auth/resolveTripAccess.ts`). 로그인한 만든 사람이면 세션으로 다시 받는다. 아니면 저장된 초대 코드의 입장 화면으로 보낸다. 둘 다 아니면 안내한다.
- API나 실시간 서버가 토큰을 거절하면 토큰을 지우고 한 번만 다시 찾는다.
- 로그아웃하면 내 여행 목록에 있는 여행의 토큰을 지운다. 같은 기기를 다른 사람이 쓰는 경우를 막는다.
- 만든 사람은 참여자의 `owner`로 알아본다. 색으로 알아보지 않는다. 입장 화면의 이름 고르기에서 빼고, 여행 화면 참여자 목록에 "만든 사람"을 붙인다.

## 실시간 연결 (`src/realtime/`)

- 여행 화면은 `useTripConnection`으로 같은 출처의 `/realtime`(https면 wss)에 연결한다. 문서 이름은 `trip:{여행 id}`, 토큰은 공급자의 `token`이다.
- 편집 권한이면 같은 문서를 IndexedDB `tripcanvas.trip:{여행 id}`에도 저장한다(`y-indexeddb`). 끊겨도 이 기기에 남고, 다시 연결되면 합쳐진다.
- 보기 권한이면 기기에 저장하지 않는다. 서버가 보기 연결의 변경을 받지 않아서, 기기에만 남은 내용이 서버와 같은 것처럼 보이기 때문이다.
- 연결 상태는 `connecting`, `connected`, `synced`, `disconnected`, `unavailable`, `rejected`다. `synced`는 서버와 문서를 맞췄다는 뜻이지 내 변경이 저장됐다는 뜻이 아니다.
- 서버가 거절한 이유가 `permission-denied`일 때만 토큰 문제(`rejected`)로 본다. 다른 이유(예: `document-unavailable`)는 `unavailable`로 두고 토큰을 지우지 않는다.
- `unavailable`이거나 서버가 문서 연결만 닫으면 열린 소켓으로 다시 들어간다(`provider.authenticate()`). 1초부터 두 배씩, 30초까지 기다린다. 문서를 맞추면 처음부터 센다.
- 보기 권한이면 서버가 읽기 전용으로 받고 화면에 표시한다. 쓰기 막기는 `connection.readOnly`만 믿지 않는다. 인증 응답 전에는 `false`라서 토큰의 `role`로도 판단한다.
- 토큰이 바뀌면 `key`로 컴포넌트를 새로 만들어 연결을 다시 연다.
- 화면 테스트는 `src/test/fakeConnection.ts`로 연결을 바꿔 끼운다. jsdom에는 WebSocket 서버와 IndexedDB가 없다.
- `connectTrip`은 공급자와 기기 저장을 바꿔 끼울 수 있다(`createProvider`, `createLocalStore`). `tripConnection.test.ts`가 이것으로 상태와 다시 시도를 시험한다.

## Yjs 로직 (`src/collab/`)

- **Yjs 문서를 읽고 쓰는 코드는 모두 `src/collab/`에 둔다.** 컴포넌트는 이 함수들을 부르기만 하고 `Y.Map`, `Y.Doc`을 직접 고치지 않는다.
- **React, 카카오맵, DOM을 가져오지 않는 순수 함수로 쓴다.** 문서와 값을 받아 읽거나 쓴다.
- **사용자 동작 하나는 `doc.transact()` 한 번으로 쓴다.**
- **문서 두 개로 동시 편집을 흉내 낸 단위 테스트를 함께 쓴다.** 각자 고치고, `Y.applyUpdate`로 서로 합친 뒤, 결과와 두 문서가 같은지를 객체로 비교한다. 예시는 `docs/realtime.md`의 '테스트'에 있다.
- 투표, 확정, 숙소 확정, 순서 바꾸기, 핀 지우기는 이 테스트 없이 올리지 않는다.
- 이 폴더를 고쳤으면 PR 전에 `realtime-reviewer` 에이전트로 검토한다.

## 테스트

- 순수 함수 테스트는 Node 환경에서 돈다(`vite.config.ts`의 `test.environment`).
- 화면 테스트는 파일 첫 줄에 `// @vitest-environment jsdom`을 쓰고 Testing Library로 띄운다. `afterEach`에서 `cleanup()`을 부른다.
- API는 `src/test/helpers.ts`의 `fakeFetch`로 흉내 낸다. `"GET /api/me"` 꼴의 키로 응답을 정하고, 정하지 않은 요청은 서버가 꺼진 것처럼 실패한다.
- 앱 전체는 `src/test/renderApp.tsx`의 `renderApp(주소)`로 띄운다. 지금 주소는 `data-testid="location"`에 보인다.

## 규칙

루트 `CLAUDE.md`의 '어기면 안 되는 규칙' 중 이 폴더에 걸리는 것이다. 자세한 내용은 `docs/realtime.md`에 있다.

- **핀, 동선, 투표, 확정은 Yjs 문서에 바로 쓴다.** API 서버로 보내지 않는다.
- **한 사실은 한 키에만 쓴다.** 투표 키는 `{핀 id}:{참여자 id}`다. 숙소 확정은 `lodging` 맵으로만 판단한다.
- **맵 안에 "없으면 만들기"로 중첩 맵을 넣지 않는다.**
- **순서는 Yjs 배열이 아니라 순서 키로 정한다.**
- **커서는 화면 픽셀이 아니라 위도·경도로 보낸다.**
- **드래그 중 위치, 커서, 보는 영역은 접속 상태(awareness)로만 보낸다.** 손을 뗄 때 한 번만 문서에 쓴다.
- **카카오 REST 키를 브라우저에 두지 않는다.** 장소 검색은 API 서버를 거친다. 브라우저에는 `VITE_KAKAO_JS_KEY`만 둔다.

화면은 `docs/mockups/design-rules.md`를 따른다. 화면 글은 "~요"로 끝낸다.
