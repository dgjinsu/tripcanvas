# web/

화면이다. React + TypeScript + Vite로 만든 한 페이지 앱이다. 로그인, 내 여행 목록, 계정과 탈퇴, 여행 만들기, 초대 입장, 여행 지도 화면이 있다. 여행 지도 화면에서는 장소 검색, 지도에 직접 찍기, 핀 카드, 실시간 커서와 접속 중 아바타, 되돌리기(M3), 투표와 확정(F-12), 붙여넣기로 후보 모으기(F-11), 날짜별 동선과 보드 보기(F-07), 숙소 후보 비교(F-13), 핀 페이지(F-06), 따라가기, 오늘 모드, 구간 이동 시간, 핀 댓글, 하루 시간표, 준비물 목록, 공동 가계부, 단축키, 커서 채팅을 쓴다. 휴대폰의 공유하기로 받은 링크와 사진을 넣는 화면(`/share`)도 있다. 핀 페이지는 BlockNote로 같이 고친다. 768px보다 좁으면 휴대폰 배치(F-10)로 바뀐다.

## 명령

이 폴더에서 실행한다. Node 24와 npm을 쓴다(`.nvmrc`).

| 명령 | 하는 일 |
| --- | --- |
| `npm ci` | 의존성 설치 |
| `npm run dev` | 개발 서버. http://localhost:5173 |
| `npm run build` | 타입 검사 후 `dist/`로 빌드 |
| `npm run preview` | 빌드 결과를 띄워 보기 |
| `npm test` | Vitest 한 번 실행 |
| `npm run e2e` | 브라우저 E2E 세 장면과 접근성 점검 실행. 아래 'E2E'를 본다 |
| `npm run perf` | 핀 300개, 접속 10대로 화면 속도 재기. 아래 '성능 재기'를 본다 |
| `npm run lint` | ESLint와 Prettier 검사 |
| `npm run format` | Prettier로 고치기 |
| `npm run typecheck` | 타입 검사만 |

## 개발 서버와 다른 서버

- 화면은 반드시 http://localhost:5173으로 연다.
  - 카카오 로그인 리다이렉트가 이 주소로 돌아온다(결정 0014).
  - 카카오 JavaScript 키에 등록한 사이트 도메인도 이 주소다. 다른 주소로 열면 지도가 뜨지 않는다.
  - IP 주소로 열면 보안 컨텍스트가 아니라서 `crypto.randomUUID()`가 없고 핀 만들기가 실패한다.
- 개발 서버가 나머지를 넘긴다(`vite.config.ts`의 `server.proxy`).

  | 경로 | 가는 곳 |
  | --- | --- |
  | `/api`, `/oauth2`, `/login/oauth2` | API 서버 http://localhost:8080. `Host`를 바꾸지 않는다(`changeOrigin: false`) |
  | `/realtime` | 실시간 서버 ws://localhost:1234. 경로를 바꾸지 않는다 |

- 실시간 서버 포트는 루트 `.env`의 `REALTIME_PORT`를 따른다. 비어 있으면 1234다.
- API 서버가 꺼져 있으면 프록시가 502를 돌려준다. 화면은 "서버에 연결하지 못했어요"를 보여 준다.
- 실시간 서버가 꺼져 있으면 여행 화면이 지도 위에 "연결이 끊겼어요" 띠를 보여 주고 계속 다시 연결한다.

## 환경 변수

- 루트 `.env`를 읽는다(`vite.config.ts`의 `envDir`). 이 폴더에 `.env`를 따로 두지 않는다.
- 브라우저 코드에는 `VITE_`로 시작하는 값만 들어간다. 빌드 결과에 그대로 박히므로 비밀 값에 `VITE_`를 붙이지 않는다.
- 새 변수는 루트 `.env.example` 끝의 `# --- 화면 ---` 구역에 넣는다. 구역이 없으면 만든다.
- 운영자 값 셋(`VITE_OPERATOR_NAME`, `VITE_CONTACT_EMAIL`, `VITE_HOSTING_PROVIDER`)은 약관, 개인정보 처리방침, 도움말에 들어간다. `legal/siteInfo.ts`가 읽고, 비었으면 화면이 그 줄을 숨긴다(결정 0090).

## 운영 이미지

- `Dockerfile`이 빌드 결과를 Nginx 이미지(루트가 아닌 사용자)에 담는다. 혼자 띄우면 8080에서 화면만 내준다(`nginx.conf`).
- 운영에서는 `infra/nginx/`의 설정이 `nginx.conf`를 덮어써 HTTPS와 API·실시간 서버 넘기기를 더한다.
- 화면이 새 바깥 주소의 스크립트, 스타일, 글꼴, API를 부르면 `infra/nginx/nginx-start.sh`의 CSP에 그 주소를 더한다(결정 0054). 빠뜨리면 개발에서는 되고 운영에서만 막힌다.
- `VITE_KAKAO_JS_KEY`와 운영자 값 셋은 빌드 인자로 받아 빌드 결과에 박힌다. 배포 워크플로는 저장소 변수에서 넣는다. 새 `VITE_` 값을 운영에 쓰려면 `Dockerfile`, `.github/workflows/deploy.yml`, `infra/compose.local.yml`에 같이 더한다.

## 폴더

```
src/
  main.tsx        시작점. BrowserRouter를 둔다
  App.tsx         화면 경로: /, /trips/:tripId, /join/:code, /share, /demo, /recap/:token, /account, /terms, /privacy, /help. 나머지는 없는 페이지
  lazyPages.tsx   첫 화면 밖의 경로. 처음 열 때 화면 코드를 받는다(아래 '번들 크기')
  pages/          화면. 상태와 API 호출을 묶는다
  components/     여러 화면이 같이 쓰는 조각(머리줄, 아래 글줄, 아바타, 알림, 카카오 버튼)
  api/            API 호출 도우미(client.ts), 엔드포인트와 응답 모양(endpoints.ts), 오류 코드 → 안내 문구
  auth/           참여자 토큰 읽기, localStorage 키, 여행에 들어갈 토큰 찾기
  trip/           기간 → Day 목록과 날짜 글, 입력 규칙, 참여자 색, 주소 만들기, 이동 시간 글과 합, 하루 시간표 계산, 가계부 정산 계산
  realtime/       여행 문서를 Hocuspocus와 IndexedDB에 잇는 코드와 훅
  text/           한국어 조사 맞추기
  collab/         Yjs 문서를 읽고 쓰는 순수 함수. 화면 코드는 여기 넣지 않는다
  geo/            위도·경도 타입과 검사. 모든 폴더가 같이 쓴다
  places/         장소 검색과 카카오 핀 다시 찾기, 해외 장소 검색(Photon, 한국어는 Nominatim). API 서버를 거친다
  map/            지도 어댑터(MapView)와 카카오 구현, 해외 구현(MapLibre), 핀 그리기
  presence/       접속 상태(awareness) 보내기, 남의 커서와 아바타 그리기
  tripMap/        여행 지도 화면. 위 폴더들을 잇는다
  pinPage/        핀 페이지(F-06). BlockNote 편집기, 스키마, 페이지 머리, 남의 글 커서, 틀
  demo/           견본 여행(/demo). 채울 내용, 서버 대신 쓰는 것, 가짜 친구 커서
  share/          공유받기(F-11). 공유 글 읽기, 공유받은 사진 꺼내기, 여행 고르기, 후보로 넣기
  export/         일정 내보내기(결정 0065). 글, 인쇄 모양, 캘린더 파일
  recap/          여행 기록(결정 0082). 요약 만들기, 기록 한 장, 만들기 다이얼로그
  tripCopy/       여행 복사(결정 0079). 다이얼로그, 새 여행 만들기, 넣기 전 복사본 두기
  offline/        오프라인 보기(결정 0077). 서비스 워커 등록, 여행 정보 저장본, 기기 저장본 지우기
  legal/          이용약관과 개인정보 처리방침(결정 0090). 틀, 두 문서, 운영자 값과 시행일(판), 약관 동의 계산(결정 0093)
  help/           도움말(결정 0090). 질문과 답, 검색
  photos/         사진 올리기(#21). 줄이기, 사진 주소 규칙, 편집기의 올리기·보기. 사진 위치 읽기와 묶기(결정 0076, 0084)
  push/           댓글 알림(결정 0092). 받을 수 있는지, 이 기기의 구독 켜고 끄기, 서비스 워커의 알림 고르기, 알림을 눌러 장소 열기
  invite/         초대 링크 보내기(결정 0107). 초대 글, QR 코드 만들기와 그림, 카카오톡 공유 SDK, 휴대폰 공유하기
  test/           테스트 도우미(가짜 fetch, 가짜 연결, 가짜 지도, 접속 상태 묶음, 토큰 만들기, axe 점검과 빼는 것)
  *.test.ts(x)    테스트. 소스 옆에 둔다
e2e/
  lodging.e2e.ts  숙소 고르기 장면
  owner.e2e.ts    로그인, 약관 동의, 여행 관리 장면
  overseas.e2e.ts 해외 여행, 엔 가계부, 만든 여행이 있는 탈퇴 장면
  a11y.e2e.ts     주요 화면의 접근성 점검(axe). 대비까지 본다
  browser.ts      장면들이 같이 쓰는 브라우저 열기와 입장, 바깥 요청 막기
  stack.ts        DB와 서버를 띄우고 치운다(Playwright globalSetup)
  settings.ts     E2E 포트와 가짜 값
  seed.ts         여행과 초대를 테스트 DB에 넣기
  vite.config.ts  E2E용 화면 설정
  fakes/          가짜 카카오 서버(로그인, 장소 검색), 가짜 해외 검색과 환율(Photon, Nominatim, Frankfurter), 가짜 지도 SDK, 지어낸 장소
sw/
  sw.js           서비스 워커 원본. 빌드 때 vite.serviceWorker.ts가 파일 목록과 묶은 share/shareKeep.ts, push/pushNotice.ts를 채워 dist/sw.js로 낸다
perf/
  pins300.perf.ts 재는 장면과 기기(데스크톱, 느린 노트북, 휴대폰)
  trip.ts         핀 300개와 표, 동선, 숙소가 든 여행 만들기
  bots.ts         화면 없이 붙는 가짜 참여자 9대
  probe.ts        화면 안에서 프레임, 긴 작업, 핀이 보인 때를 재는 코드
  stack.ts        e2e/stack.ts를 다른 포트와 컨테이너로 띄운다
```

- `api/`, `auth/`, `trip/`, `text/`, `geo/`, `places/`는 React를 가져오지 않는 순수 함수다. 화면에서 쓸 계산은 여기에 두고 테스트한다.
- `.tsx` 파일은 컴포넌트만 내보낸다(`react-refresh/only-export-components`). 함수와 상수는 `.ts`에 둔다.
- 화면의 CSS는 `index.css`보다 앞에 묶인다. 경로마다 코드를 나눠도 `src/`의 CSS는 한 파일(`screens`)로 `index.css`(`base`) 앞에 둔다(`vite.screenStyles.ts`, 아래 '번들 크기'). `.card`, `.notice` 같은 공용 클래스의 값을 덮을 때는 `.card.account-profile`처럼 공용 클래스까지 붙여 쓴다.
  - 핀 페이지(`pinPage/`)와 해외 지도의 CSS만 열 때 받아 `index.css` 뒤에 붙는다.

## API와 토큰

- API는 `src/api/endpoints.ts`의 함수로만 부른다. 경로와 응답 모양은 `docs/architecture.md`의 'API'를 따른다.
- 세션으로 보내는 `POST`에는 `XSRF-TOKEN` 쿠키 값을 `X-XSRF-TOKEN`에 담는다. 쿠키가 없으면 먼저 `GET /api/me`를 불러 심는다.
- 참여자 API에는 `Authorization: Bearer {토큰}`을 붙인다.
- 사진은 바이트를 그대로 주고받는다. `client.ts`의 `apiSendBytes`(올리기)와 `apiGetBlob`(받기)을 쓴다.
- 실패하면 `ApiError`를 던진다. `status`와 ProblemDetail의 `code`로 나누고, 화면 글은 `errorMessage(error, 상황)`로 만든다. 서버에 닿지 못하면 `status`가 0이다.
- 참여자 토큰은 `tripcanvas.token.{여행 id}`, 초대로 들어올 때 쓴 코드는 `tripcanvas.invite.{여행 id}`에 둔다. 서명은 확인하지 않고 내용만 읽는다.
- 토큰이 만료 1분 전이면 만료로 본다.
- 여행 화면은 토큰이 없거나 만료되면 이 순서로 찾는다(`auth/resolveTripAccess.ts`). 로그인한 만든 사람이면 세션으로 다시 받는다. 아니면 저장된 초대 코드의 입장 화면으로 보낸다. 둘 다 아니면 안내한다.
  - 세션으로 받다가 403 `CONSENT_REQUIRED`면 약관에 동의하지 않은 사람이다. 초대 코드가 있으면 입장 화면, 없으면 첫 화면(`consent`)으로 보낸다(결정 0093).
- 들어갈 수 없을 때는 `pages/LinkErrorPage.tsx`가 안내한다(W52, 결정 0037). 경우는 `auth/linkProblem.ts`의 다섯 가지다. 없는 초대(404), 만료된 초대(410), 새 토큰까지 거절됨, 로그인 필요, 내 여행이 아님.
- 없는 여행(토큰을 받거나 여행을 받을 때 404)과 모르는 경로는 `pages/NotFoundPage.tsx`를 보여 준다(W53).
- API나 실시간 서버가 토큰을 거절하면 토큰을 지우고 한 번만 다시 찾는다.
- 로그아웃하면 내 여행 목록에 있는 여행의 토큰을 지운다. 같은 기기를 다른 사람이 쓰는 경우를 막는다. 그 여행의 저장본도 지운다(아래 '오프라인 보기').
- 첫 화면(`pages/HomePage.tsx`)은 로그인한 사람의 `GET /api/me`가 `consentRequired`이면 내 여행 목록 대신 `ConsentStep`(약관 동의)을 보여 준다(결정 0093). 주소는 그대로 `/`다.
  - 동의하면 `POST /api/me/consent`(`agreeToTerms`)에 `legal/consent.ts`의 `CURRENT_VERSIONS`를 보낸다. 409 `CONSENT_OUTDATED`면 새로 고치라고 알린다.
  - 처음 동의한 사람(이전 `consent`가 null)에게만 `WelcomeStep`(환영)을 보여 준다. 기록하지 않는다. `새 여행 만들기`는 `MyTrips`의 `startWithForm`으로 여행 만들기 칸을 연다.
  - `동의하지 않아요`는 로그아웃하고, 바뀐 판이었으면 내가 만든 여행의 토큰과 저장본도 지운다. 첫 화면의 `Landing`이 `declined`로 한 번 알린다.
- 첫 화면은 이 기기에 쓸 수 있는 토큰이 있는 여행(`listUsableTokens`)을 "초대받은 여행"(로그인 전에는 "이 기기에서 들어간 여행")으로 보여 준다. 내가 만든 여행은 뺀다. 그 토큰으로 여행과 참여자를 받고, 401이나 404면 토큰을 지운다.
- 내 여행 목록은 다가오는 여행(하는 중 포함, 출발이 가까운 순서)과 지난 여행(최근 순서)으로 나눈다(`trip/tripList.ts`). 카드에 기간, N박 M일, D-n, 장소 수, 참여자 아바타를 보여 준다.
- 보관한 여행(`archivedAt`)은 `groupTrips`가 따로 모은다. `TripSections`가 맨 아래 접힌 '보관한 여행'으로 그린다. 초대받은 여행과 저장본 목록도 같다. 보관과 되돌리기는 내 여행 목록의 `useTripArchive`와 여행 설정의 `ArchiveSection`(`OwnerTools.setArchived`)이 한다. 되돌린 응답에는 `archivedAt`이 없어서 목록은 값을 null로 바꾼다([결정 0108](../docs/decisions/0108-trip-archive-folds-list-stays-editable.md)).
- 만든 사람은 참여자의 `owner`로 알아본다. 색으로 알아보지 않는다. 입장 화면의 이름 고르기에서 빼고, 여행 화면 참여자 목록에 "만든 사람"을 붙인다.
- 세션으로 보내는 `DELETE`(내보내기, 여행 지우기, 링크 끄기, 기록 링크 끄기, 탈퇴)와 `PUT`(기록 올리기)도 `X-XSRF-TOKEN`을 담는다.
- 계정 화면은 `pages/AccountPage.tsx`(`/account`)다([결정 0089](../docs/decisions/0089-account-delete-owned-trips-then-unlink.md)). 내 여행 목록 머리줄의 내 이름(`.account-link`)으로 들어간다. 로그인하지 않았으면 첫 화면으로 보낸다.
  - 우리가 가진 값(닉네임, 카카오 로그인, 약관에 동의한 날, 내가 만든 여행 수)만 보여 준다. 고치는 칸은 없다.
  - 약관에 동의하기 전에도 열린다. 바뀐 판을 거절할 사람이 여기서 탈퇴한다.
  - 도움 링크는 `/help`, `/terms`, `/privacy`다.
  - 탈퇴는 `WithdrawDialog`가 지워지는 것, 다른 사람과 함께 쓰는 여행(참여자가 둘 이상), 남는 것을 보여 주고 한 번 더 묻는다. 내가 만든 여행 목록을 받기 전에는 누를 수 없다.
  - 탈퇴하면(`deleteAccount`) 내가 만든 여행마다 `forgetJoinedTrip`을 부르고 첫 화면으로 간다. 주소 상태 `withdrawn`으로 "탈퇴했어요"를 한 번 띄운다. 초대받은 여행의 토큰은 남긴다.

## 실시간 연결 (`src/realtime/`)

- 여행 화면은 `useTripConnection`으로 같은 출처의 `/realtime`(https면 wss)에 연결한다. 문서 이름은 `trip:{여행 id}`, 토큰은 공급자의 `token`이다.
- `useTripConnection`은 `{ state, connection }`을 돌려준다. `connection`에는 여행 문서(`doc`)와 접속 상태(`awareness`)가 있다. 연결하기 전과 닫은 뒤에는 `null`이다.
- 연결을 닫으면 문서도 없어진다. 문서에 묶인 되돌리기(`createTripUndo`)는 그때 함께 없어진다.
- 편집 권한이면 같은 문서를 IndexedDB `tripcanvas.trip:{여행 id}`에도 저장한다(`y-indexeddb`). 끊겨도 이 기기에 남고, 다시 연결되면 합쳐진다.
- 보기 권한이면 기기에 저장하지 않는다. 서버가 보기 연결의 변경을 받지 않아서, 기기에만 남은 내용이 서버와 같은 것처럼 보이기 때문이다.
- 연결 상태는 `connecting`, `connected`, `synced`, `disconnected`, `unavailable`, `rejected`다. `synced`는 서버와 문서를 맞췄다는 뜻이지 내 변경이 저장됐다는 뜻이 아니다.
- 끊긴 뒤 공급자가 다시 잇는 시도 중에도 `disconnected`다. `connecting`은 처음 연결할 때뿐이다. 화면의 끊김 알림이 시도마다 깜빡이지 않게 한다.
- `connection.reconnect()`는 기다리지 않고 바로 다시 연결한다(화면의 `지금 연결`). 예약한 문서 재시도가 있으면 지금 하고, 끊긴 소켓은 `provider.connect()`로 바로 연다. 재시도 간격은 처음부터 세지 않는다. `rejected`거나 닫은 뒤에는 아무것도 안 한다.
- 서버가 거절한 이유가 `permission-denied`일 때만 토큰 문제(`rejected`)로 본다. 다른 이유(예: `document-unavailable`)는 `unavailable`로 두고 토큰을 지우지 않는다.
- `unavailable`이거나 서버가 문서 연결만 닫으면 열린 소켓으로 다시 들어간다(`provider.authenticate()`). 1초부터 두 배씩, 30초까지 기다린다. 문서를 맞추면 처음부터 센다.
- 보기 권한이면 서버가 읽기 전용으로 받고 화면에 표시한다. 쓰기 막기는 `connection.readOnly`만 믿지 않는다. 인증 응답 전에는 `false`라서 토큰의 `role`로도 판단한다.
- 토큰이 바뀌면 `key`로 컴포넌트를 새로 만들어 연결을 다시 연다.
- 화면 테스트는 `src/test/fakeConnection.ts`로 연결을 바꿔 끼운다. jsdom에는 WebSocket 서버와 IndexedDB가 없다. 접속 상태가 필요하면 `setAwareness`로 붙인다.
- `connectTrip`은 공급자와 기기 저장을 바꿔 끼울 수 있다(`createProvider`, `createLocalStore`). `tripConnection.test.ts`가 이것으로 상태와 다시 시도를 시험한다.
- 핀 페이지는 `usePageConnection(문서 이름, 토큰, 기기 저장 여부)`로 따로 연결한다. 페이지를 열 때 연결하고 닫으면 버린다. 상태와 다시 시도는 여행 문서와 같다(`connectPage`).
  - 문서 이름은 `trip/links.ts`의 `pageDocumentName(여행 id, 핀 id)`로 짓는다. 핀 id가 소문자 UUID가 아니면 `null`이고, 그 핀은 페이지 열기를 보여 주지 않는다.
  - `connectDocument`의 `prepare`는 문서를 만들자마자, 기기 저장본과 서버보다 먼저 부른다. 핀 페이지는 여기서 씨앗을 넣는다(`collab/pinPage.ts`의 `seedPage`).
- 여행 화면은 `useTripConnection`의 `prepare`로 복사해서 만든 여행의 복사본을 넣는다(`tripCopy/pendingCopy.ts`, 결정 0079).

## Yjs 로직 (`src/collab/`)

- **Yjs 문서를 읽고 쓰는 코드는 모두 `src/collab/`에 둔다.** 컴포넌트는 이 함수들을 부르기만 하고 `Y.Map`, `Y.Doc`을 직접 고치지 않는다.
- **React, 카카오맵, DOM을 가져오지 않는 순수 함수로 쓴다.** 문서와 값을 받아 읽거나 쓴다.
- **사용자 동작 하나는 `doc.transact()` 한 번으로 쓴다.**
- **문서 두 개로 동시 편집을 흉내 낸 단위 테스트를 함께 쓴다.** 각자 고치고, `Y.applyUpdate`로 서로 합친 뒤, 결과와 두 문서가 같은지를 객체로 비교한다. 예시는 `docs/realtime.md`의 '테스트'에 있다.
- 투표, 확정, 숙소 확정, 순서 바꾸기, 핀 지우기는 이 테스트 없이 올리지 않는다.
- 이 폴더를 고쳤으면 PR 전에 `realtime-reviewer` 에이전트로 검토한다.
- 맵 이름은 `collab/tripDoc.ts`의 `tripMaps(doc)`로만 꺼낸다.
- 쓰기 함수는 모두 마지막 인자로 출처(`origin`)를 받는다. 화면은 `createTripUndo(doc).origin`을 넘긴다. null과 undefined는 받지 않는다(`WriteOrigin`).
- 잘못된 입력은 `RangeError`를 던진다. 화면이 `PIN_TEXT_MAX`, `isLatLng`, `isCategory`로 먼저 막는다.
- 없는 핀을 고치면 `false`다. 다른 사람이 막 지운 핀일 수 있어서 오류로 보지 않는다.
- `pins`의 `Y.Map`은 모두 핀으로 읽는다. 위치가 없는 직접 핀은 `position`이 null이다. 지도에 그리지 않고 '위치를 찾지 못함'에 둔다(결정 0017).
- 동선 항목, 표, 숙소 확정은 `readPin(doc, pinId)`가 `null`이면 없는 것으로 본다.
- 투표는 `collab/votes.ts`의 `vote`·`unvote`로 쓴다. 다시 누르면 취소하는 것은 화면이 지금 표를 보고 정한다.
- 확정과 동선 항목은 `collab/route.ts`가 쓴다(결정 0021).
  - `confirmPin(doc, pinId, day, ctx)`는 확정과 동선 항목을 한 트랜잭션에서 쓴다. `day`가 null이면 `나중에 정하기`다. 숙소 핀이면 `false`다.
  - `stops`의 키는 핀 id, 값은 `{ day, order }`다. 순서 키는 `fractional-indexing`으로 짓고 코드 단위로 비교한다.
  - `readRoute(doc, Day 수)`는 확정 핀만 Day마다 나눈다. 숙소 핀, 기간 밖 Day, 모양이 틀린 항목은 Day가 없는 확정 핀으로 본다.
  - 숙소 핀은 `confirmed`를 읽지 않는다. 숙소 확정은 `lodging`으로만 한다.
  - 순서 바꾸기와 Day 사이 옮기기는 `moveStop(doc, pinId, day, 앞 핀 id, 뒤 핀 id, origin)` 하나로 한다. 키가 같은 이웃이면 뒤쪽 항목의 키를 같은 트랜잭션에서 다시 짓는다(결정 0025).
  - 보드에서 놓기는 `placePin(doc, pinId, day, 앞 핀 id, 뒤 핀 id, ctx)`다. 후보면 확정과 자리를 한 트랜잭션에서 쓰고, 이미 확정한 핀이면 자리만 옮긴다(결정 0038).
- 숙소 확정은 `collab/lodging.ts`가 쓴다(결정 0026).
  - `confirmLodging(doc, pinId, 밤 목록, ctx)`는 고른 밤을 모두 한 트랜잭션에서 쓴다. 이미 이 숙소인 밤도 다시 쓴다. 숙소 핀이 아니면 `false`다.
  - `unconfirmLodging`은 지금도 이 숙소를 가리키는 밤만 지운다.
  - `readLodging(doc, Day 수)`는 기간 밖 밤, 숙소가 아닌 핀, 모양이 틀린 키를 걸러 낸다. 지우지 않는다.
  - 탈락과 Day의 시작·끝 숙소는 `lodgingStates`, `dayLodging`으로 계산한다. 문서에 쓰지 않는다.
- 1박 가격은 `setPinPrice`로 쓴다. 0부터 `PRICE_MAX`(1억)까지의 정수다. 화면 글은 `trip/price.ts`의 `formatWon`·`parseWon`으로 바꾼다.
- 투표로 정할 자리는 `collab/slots.ts`가 쓴다(결정 0062).
  - **화면은 `readTripPins`로 읽은 핀을 쓴다.** 자리(`pin.slot`)에 후보와 정한 장소가 채워지고, 정한 장소 핀에는 `takenBy`가 붙는다. `collab/`의 다른 함수는 합치지 않은 `readPins`를 본다.
  - 합친 핀의 id는 자리다. 이름, 카테고리, 위치를 고치는 함수에 장소의 값이 들어가지 않게 한다. 자리 이름은 `pin.name`이 아니라 `pin.slot.title`이다.
  - 자리에는 `confirmPin`, `unconfirmPin`, `vote`, `movePin`이 false를 돌려준다. Day는 `setPinDay`로 바꾼다.
- 투표 마감은 `collab/voteEnds.ts`가 쓴다([결정 0097](../docs/decisions/0097-vote-deadline-per-slot-and-candidates.md)).
  - 자리의 마감은 자리 핀의 `voteEnds` 필드(`pin.slot.ends`), 후보 목록의 마감은 `voteEnds` 맵의 `candidates` 키다. 값은 `{ endsAt, by, at }` 한 값이다.
  - `setSlotVoteEnd`, `setCandidatesVoteEnd`에 null을 넘기면 지운다. 지난 때를 막는 것은 화면이다.
  - 문서는 마감 뒤의 표를 막지 않는다. 막는 것은 화면이고, 읽는 쪽은 늦은 표도 센다. 마감이 지나도 문서에 아무것도 쓰지 않는다.
- 준비물은 `collab/packing.ts`가 쓴다(결정 0060, [0098](../docs/decisions/0098-packing-groups-positions-counts-bulk-add.md)).
  - 맡은 사람 자리의 `EACH`("each")가 각자 챙길 것이다. `setPacked`는 지금 종류를 보고 함께 체크나 내 체크를 바꾼다.
  - 항목마다 맵을 두지 않는다. 글과 처음 자리는 `packingItems`, 묶음과 묶음 안의 순서 키는 `packingPositions`의 한 값, 개수는 `packingCounts`, 맡은 사람과 체크는 다른 맵이다.
  - `packingItems`의 순서 키는 넣을 때만 짓는다. 옮겨도 고치지 않는다. 자리 값이 없거나 틀리면 `readPacking`이 묶음 없이 이 자리에 둔다.
  - 여러 개는 `addPackingItems`로 한 트랜잭션에 넣는다. 100개까지 남은 만큼만 넣고 넣은 id를 돌려준다. 100개가 있으면 `addPackingItem`이 `null`이다. 동시에 넣어 넘은 것은 모두 읽는다.
  - 글, 묶음, 개수는 `editPackingItem`으로 한 번에 고친다. 화면은 고치기를 열 때와 달라진 칸만 넘긴다(`packingViews.ts`의 `draftChanges`). 묶음을 바꾸면 새 묶음의 맨 뒤다.
  - 옮기기는 `movePackingItem(doc, id, { group, before, after }, origin)`이다. 규칙은 `moveStop`과 같다. 묶음 순서는 `compareGroups`(가나다, 묶음 없음이 끝)다.
- 가계부는 `collab/expenses.ts`가 쓴다(결정 0064).
  - `updateExpense`에는 사람이 바꾼 칸만 넘긴다. 폼의 값을 통째로 넘기면 고치는 동안 남이 바꾼 칸을 덮는다. 화면은 `ledgerViews.ts`의 `changedFields`로 고른다. 기준값은 `openExpense`가 연 때의 줄에서 바로 만든다. 초안 글을 다시 읽어 만들지 않는다. 소수 자리 표가 브라우저마다 달라 읽기가 실패할 수 있다(결정 0094).
  - 몫과 정산은 `trip/settlement.ts`가 계산한다. 참여자 id의 코드 순서만 본다. 문서에 쓰지 않는다.
  - 금액 칸은 `money`(`collab/money.ts`의 `Money`: 통화, 금액, 환율)다([결정 0094](../docs/decisions/0094-ledger-currency-row-rate-krw-settlement.md)). 원은 정수로, 다른 통화는 셋을 묶은 한 값으로 쓴다(`moneyValue`). 셋을 나눠 쓰지 않는다.
  - 원화 값(`Expense.won`)은 `wonOf`가 글자 자리로 곱해 반올림한다. 부동소수점 곱으로 다시 셈하지 않는다. 정산은 `won`만 본다.
  - 분류(`Expense.category`)는 Day처럼 없어도 되는 칸이다([결정 0099](../docs/decisions/0099-ledger-budget-categories-stats.md)). 코드는 `EXPENSE_CATEGORIES`다. 모르는 코드는 null로 읽고, 사람이 분류를 바꾸지 않으면 덮지 않는다.
  - 예산은 `collab/budget.ts`가 `ledger` 맵의 `budget` 한 값(`{ amount, per }`)으로 쓴다. 금액과 기준을 나눠 쓰지 않는다. 남은 돈과 통계는 `trip/ledgerStats.ts`가 계산하고 문서에 쓰지 않는다.
- 정산대로 보낸 돈은 `collab/payments.ts`가 쓴다([결정 0100](../docs/decisions/0100-ledger-payments-recorded-apart.md)).
  - 키는 `{보낸 사람}:{받은 사람}:{차례}`다. `recordPayment`가 차례를 센다. 같은 정산 줄을 두 화면이 동시에 누르면 같은 키라서 한 기록만 남는다. 키를 UUID로 바꾸지 않는다.
  - 고치기 함수는 없다. 받았다는 확인(`confirmPayment`)만 값을 통째로 다시 쓴다. 받은 사람만 쓸 수 있다.
  - 확인은 출처를 받지 않고 되돌리기에 담기지 않는 출처로 쓴다. 되돌리면 그사이 남이 지운 기록이 되살아난다.
  - 보낸 돈은 `settle(사람들, 보낸 돈)`에만 넘긴다. `balances`(낸 돈과 몫)에 넣지 않는다. 예산과 통계(`trip/ledgerStats.ts`)도 `balances`만 본다.
- 사람이 적은 구간 이동 시간은 `collab/legTimes.ts`가 쓴다([결정 0104](../docs/decisions/0104-manual-leg-travel-time.md)).
  - 키는 `legTimeKey(앞 핀 id, 뒤 핀 id)`, 값은 `{ minutes, mode }` 한 값이다. 시간과 수단을 나눠 쓰지 않는다.
  - 순서를 바꾸거나 핀을 지워도 값을 지우지 않는다. 화면은 지금 동선에서 이웃한 두 핀의 키로만 찾는다(`tripMap/legTimeViews.ts`의 `manualOf`).
  - 카카오 길찾기 값을 여기에 쓰지 않는다(결정 0007).
- 댓글은 `collab/comments.ts`가 쓴다(결정 0059).
  - `addComment`만 출처를 받지 않는다. 되돌리기에 담기지 않는 출처로 쓴다. 지우기(`deleteComment`)는 다른 쓰기처럼 `undo.origin`을 받는다.
  - 고치기 함수를 만들지 않는다. 남이 동시에 지운 댓글이 되살아난다.
  - `addComment`는 `added`, `no-pin`(남이 막 지운 핀), `full`(1,000개)을 돌려준다.
  - 누가 지울 수 있는지는 화면이 `canDeleteComment`로 본다.
  - 부른 사람은 글 안의 `<@참여자 id>`다(결정 0075). 만들고 나누고 세는 것은 `collab/mentions.ts`가 한다. 글을 그대로 보여 주는 곳을 새로 만들면 `splitMentions`나 `mentionText`로 이름을 넣는다.
- 지운 장소는 `collab/deletedRecord.ts`(기록 모양, 모으기, 버리기)와 `collab/deletedPins.ts`(읽기, 되살리기)가 맡는다(결정 0078).
  - `deletePin(doc, pinId, ctx)`는 지운 사람(`participantId`)을 받는다. 지우는 트랜잭션에서 기록을 쓰고 오래된 기록을 버린다. 핀을 가리키는 값을 새 맵에 두면 `snapshotPin`과 `restorePin`에도 더한다.
  - 구간 이동 시간(`legTimes`)은 일부러 넣지 않는다. 핀을 지워도 지우지 않아서 되살리면 그대로 보인다(결정 0104).
  - `restorePin(doc, pinId, { origin, dayCount })`는 `restored`, `live`(이미 있음), `gone`(기록 없음)을 돌려준다. `restored`에는 기간 밖 Day와 돌려놓지 못한 밤, 자리가 있다.
  - `readDeletedPins(doc, 지금)`은 30일 안, 핀이 살아 있지 않은 기록만 최근 것부터 200개 돌려준다.
- 핀 페이지 문서는 `collab/pinPage.ts`와 `collab/pageUndo.ts`, 읽기만 하는 `collab/pagePhotos.ts`(결정 0082)만 안다(결정 0028, 0055).
  - 내용은 BlockNote가 조각 `document-store`(`pageFragment(doc)`)에 쓴다. 다른 코드는 페이지 문서에 쓰지 않는다.
  - 편집기를 붙이기 전에 `seedPage(doc)`로 씨앗을 넣는다. 빈 페이지를 둘이 따로 처음 고쳐도 글이 사라지지 않는다. 씨앗의 모양과 clientID는 바꾸지 않는다.
- 저장한 핀 페이지 틀은 `collab/savedTemplates.ts`가 쓴다(결정 0101).
  - `saveTemplate`과 `deleteSavedTemplate`은 출처를 받지 않는다. 되돌리기에 담기지 않는 출처로 쓴다.
  - 고치기 함수를 만들지 않는다. 남이 동시에 지운 틀이 되살아난다.
  - `blocks`의 모양은 보지 않고 개수와 JSON 길이만 센다. BlockNote 블록으로 바꾸고 거르는 것은 `pinPage/templateBlocks.ts`다.
  - `saveTemplate`은 `saved`, `empty`, `too-big`, `full`(30개)을 돌려준다. 누가 지울 수 있는지는 화면이 `canDeleteTemplate`으로 본다.
- 여행 복사는 `collab/tripCopy.ts`가 한다(결정 0079).
  - `buildTripCopy`는 지금 문서를 읽어 복사본을 **Yjs 업데이트 바이트로 한 번** 짓는다. 넣을 때는 `applyTripCopy`로 그 바이트를 넣는다. 같은 바이트라서 두 창이 함께 넣어도 한 번만 들어간다.
  - 몸통은 `writeTripCopy`다. 옛 id → 새 id(`TripCopyIds`)를 돌려준다. 견본 가져오기(`collab/demoImport.ts`, 결정 0102)가 그 위에 내 표, 내 댓글, 준비물의 맡은 사람과 체크, 가계부를 같은 트랜잭션에서 더 쓴다. 견본 친구의 id는 남기지 않는다.
  - 바이트를 다시 짓지 않는다. 다시 지으면 핀 id와 clientID가 달라져 핀이 두 벌 생긴다.
  - 복사본에 새 값을 더하면 `readPins` 같은 읽기 함수로 거른 값만 쓴다. 여행 복사는 표, 투표 마감, 댓글, 가계부, 사람에게 맡긴 것, 체크를 옮기지 않는다. 견본 가져오기만 아래처럼 내 것을 더 옮긴다.
- 되돌리기는 `createTripUndo`로만 한다. 한 번에 한 단계만 꺼낸다. 효과가 없어진 단계면 `undo()`가 `false`이고 아무것도 바뀌지 않는다(결정 0017).

## 장소 검색 (`src/places/`)

- 화면은 `PlaceSearch` 인터페이스로만 장소를 찾는다. 카카오를 직접 부르지 않는다.
- 어댑터는 `createApiPlaceSearch(() => 지금 토큰)`으로 만든다. 부를 때마다 토큰을 읽는다.
- 검색 입력칸은 `createPlaceSearchBox`를 `useSyncExternalStore`로 구독한다.
  - 화면을 떠날 때는 `setInput("")`으로 비운다. 기다리는 검색과 받는 중인 응답을 버린다.
  - `dispose()`는 상자를 다시 쓸 수 없게 닫는다. StrictMode가 이펙트를 두 번 돌리면 닫힌 상자를 쓰게 되니 화면에서는 부르지 않는다.
- 검색 입력칸과 붙여넣기는 여행 지역에서 가까운 결과를 먼저 받는다(`tripArea.ts`, 결정 0040).
  - 여행 화면마다 `createTripArea(search, 지역)` 하나를 둔다. 지역이 바뀌면 `setRegion`을 부른다.
  - 이어 받는 쪽은 1쪽 결과의 `area`를 넘긴다. 그사이 지역이 바뀌어도 같은 지역으로 찾는다.
  - 지역의 중심 좌표는 이 객체의 메모리에만 둔다. 지역을 못 찾으면 좌표 없이 찾는다.
- 결과로 카카오 핀을 만들 때 `kakao.query`는 입력칸 글이 아니라 `state.pinQuery`를 쓴다. 가까운 순서로 찾았으면 "부산 스타벅스"처럼 지역이 앞에 붙는다. 이 값이어야 다시 찾을 때 같은 장소가 나온다.
- 핀을 만든 뒤 `resolver.remember(place)`를 부른다. 방금 만든 핀을 다시 찾지 않는다.
- 카카오 핀은 여행 화면마다 `createPlaceResolver` 하나로 다시 찾는다. 먼저 `peek(placeId)`를 보고, 없으면 `resolveKakaoPin`을 부른다.
  - 검색어 그대로 없으면 `splitRegionQuery`로 지역과 이름을 나눠 그 지역의 중심 좌표로 다시 찾는다. 지금 여행 지역은 보지 않는다(결정 0040).
  - `null`이면 후보 목록에 "위치를 찾지 못함"을 보여 준다.
  - 던지면 "다시 찾기"로 다시 시도할 수 있다.
  - 같은 장소를 다른 검색어로 넣은 핀이 있으면, 한 검색어로 못 찾았을 때 아직 안 써 본 검색어로 다시 찾는다.
  - 찾는 사이 검색 결과로 그 장소를 찾았으면, 늦게 온 "못 찾음"이나 실패로 덮지 않는다. 못 찾음을 받으면 `peek`을 한 번 더 본다.
  - 실패하면 다른 검색어로 넘어가지 않고 "다시 찾기"를 기다린다. 결과를 받은 검색어만 써 본 것으로 친다(결정 0020).
  - 호출 제한(429)으로 실패했으면 `Retry-After`만큼 기다렸다가 저절로 하나씩 다시 찾는다(`tripMap/lookupRetry.ts`). 핀마다 세 번까지다. 다른 실패는 사람이 `다시 찾기`를 눌러야 한다.
  - 동시에 6개까지 찾는다. 찾은 값은 바로 바꾸고 화면에는 100ms마다 모아서 알린다. 알릴 때마다 지도 화면 전체를 다시 그려서다(결정 0046).
- 찾은 값은 메모리에만 둔다. localStorage, IndexedDB, 접속 상태, 문서에 넣지 않는다(결정 0007).
- 검색 결과 목록 아래에 `PLACE_SEARCH_ATTRIBUTION`("장소 검색: 카카오맵 오픈 API")을 적는다. 해외 여행은 `WORLD_SEARCH_ATTRIBUTION`이다. 화면은 `services.searchSource`를 적는다.
- `normalizePlaceQuery`는 앞뒤 공백을 지우고 100자에서 자른다. `kakao.query`의 길이 제한(`PIN_TEXT_MAX`)과 같다.

## 지도와 접속 상태 (`src/map/`, `src/presence/`)

- 화면은 카카오 SDK를 직접 부르지 않고 `MapView`만 쓴다. 카카오는 `src/map/kakao*.ts`와 `loadKakaoSdk.ts`에만 있다. 카카오톡 공유는 `src/invite/kakaoShare.ts`에만 있다(결정 0107). MapLibre는 `src/map/world*.ts`에만 있다(아래 '해외 여행').
- `addMarker`는 요소의 왼쪽 위를 그 점에 둔다. 기준점은 요소가 CSS `transform`으로 맞춘다.
- 카카오 지도는 화면 밖 핀의 요소를 페이지에서 뺀다. `[data-pin-id]` 요소가 없다고 핀이 없는 것이 아니다.
- 핀 층은 문서도 접속 상태도 쓰지 않는다. 끄는 동안은 접속 상태로만 보낸다. 손을 떼면 문서에 한 번 쓴 뒤 `drag`를 `null`로 보낸다(결정 0018).
- 끌기는 `pinDragHandlers(useMapPresence(map, awareness), commit)`로 잇는다. `commit`은 문서에 썼으면 `true`를 돌려준다.
- 커서와 `drag`, `chat`은 `startLocalPointer`의 한 제한기로 보낸다. 따로 `setLocalStateField`로 보내지 않는다.
- 따라가기는 `presence/followView.ts`(순수 함수), `viewTracker.ts`(움직인 이유와 보내기), `mapGlide.ts`(매 프레임 옮기기), `followSession.ts`(따라가기와 멈추기), `tripMap/useFollow.ts`(화면에 잇기)다(결정 0048).
  - 화면에서 지도를 옮길 때는 `map.panTo`, `setView`, `fitBounds`를 바로 부르지 않고 `useFollow`의 `move`를 쓴다. 바로 부르면 카카오 좌표가 접속 상태로 나갈 수 있다.
  - 휴대폰에서 핀이나 장소로 옮길 때는 `move.toPin`, `move.toPlace`에 비울 자리(`padding`)를 넘긴다. 지도 가운데는 `map/centerFor.ts`가 셈한다. 남을 따라 핀으로 옮길 때 비울 자리는 `useFollow`의 `pinPadding`이다.
  - `MapView.onUserMove`는 사람이 끌거나 확대할 때만 부른다. 가짜 지도는 `userDrag`, `userZoom`으로 흉내 낸다.
- 커서 채팅은 `presence/chatText.ts`(글 규칙), `chatSession.ts`(여닫기와 시간), `chatCursors.ts`(마지막 자리), `chatExpiry.ts`(받은 글의 만료), `chatAnnouncer.ts`(낭독기), `CursorChat.tsx`(내 입력칸), `tripMap/useCursorChat.ts`(화면에 잇기)다(결정 0056).
  - 글도 `startLocalPointer`의 제한기로 보낸다(`say`). 글자를 칠 때 `TripMapScreen`을 다시 그리지 않는다. `CursorChat`만 구독한다.
  - 한글을 조합하는 중의 Enter는 조합이 끝난 뒤에 닫는다. 닫은 뒤에 늦게 온 입력은 버린다.
- 한 글자 키를 들을 때인지는 `tripMap/shortcutKeys.ts`의 `hearsSingleKey`가 정한다. 커서 채팅의 `/`는 `isChatKey`로 알아본다.
- 받은 접속 상태는 `parsePresence`로만 읽는다. 참여자 색은 `#RRGGBB`만 받는다. CSS로 바깥 주소를 부르는 값을 막는다.
- 커서는 기기마다 그리고, 아바타는 참여자 id마다 그린다.
- `MapCanvas`는 부모를 가득 채운다. 크기는 부모가 정한다.
- 선은 `addLine(점들, { color, width, opacity })`로 그린다. 핀 아래에 놓인다. `LineLayer`가 `mapLines.ts`로 바뀐 선만 고친다. 가짜 지도는 `lines()`로 그린 선을 돌려준다.
- 겹친 후보 묶기(결정 0074)는 `map/pinClusters.ts`(순수 함수), `clusterMarkers.ts`(묶음 마커), `PinLayer`의 `onOpenCluster`다.
  - `PinView.clusterable`인 핀만 묶는다. 정하는 것은 `tripMap/pinViews.ts`의 `buildPinViews`다.
  - 같은 확대에서는 지도를 끌어도 묶음이 같다. `PinLayer`는 확대 레벨(`getView().level`)이 바뀔 때와 핀이 바뀔 때만 다시 센다. 묶음이 그대로면 마커를 고치지 않는다.
  - 카카오 레벨 3보다 크게 확대하면 묶지 않는다(`CLUSTER_MIN_LEVEL`).
  - 묶음 자리는 카카오 좌표에서 나온 값이다. 그리는 데만 쓰고 문서와 접속 상태에 넣지 않는다.
- 원은 `addCircle(가운데, 반지름 m, 모양)`으로 그린다. 선 아래에 놓이고 이벤트를 달지 않는다. `CircleLayer`가 `mapCircles.ts`로 바뀐 원만 고친다. 가짜 지도는 `circles()`로, E2E 가짜 SDK는 `[data-fake-circle]` 요소로 그린다.

## 여행 지도 화면 (`src/tripMap/`)

- 머리(`TripHeader`)에 첫 화면으로 가는 꺾쇠(`내 여행`)가 있다. 편집 권한이거나 만든 사람이면 `설정`으로 여행 설정 다이얼로그(`TripSettingsDialog`, 시안 W43)를 연다.
  - 기본 정보(제목, 기간, 지역)는 편집 권한이면 고친다(결정 0033). 폼은 `components/TripForm.tsx`다. 여행 만들기와 같이 쓴다.
  - 기간을 줄이면 `periodEdit.ts`의 `periodImpact`로 기간 밖으로 나가는 Day의 장소 수와 숙소 밤을 알린다. 문서는 고치지 않는다.
  - 저장하면 `TripView`가 여행을 바꾸고 접속 상태에 `tripRevision`을 보낸다(`announceTripRevision`). 다른 기기는 값이 바뀐 기기를 보면(`hasNewTripRevision`) 여행을 다시 받는다. 화면으로 돌아올 때와 문서를 다시 맞출 때도 다시 받는다.
  - 다시 받기는 `trip/tripRefresh.ts`의 `createTripRefresher`로 한다. 2초에 한 번으로 묶고 마지막 요청의 응답만 쓴다.
  - 폼을 연 뒤 남이 고쳤으면 알리고, 저장할 때 `mergeTripEdit`으로 내가 바꾼 칸만 내 값을 쓴다.
  - 고른 Day 탭이 기간 밖이 되면 마지막 Day를 보여 준다.
- 머리의 `내보내기`는 권한과 상관없이 있다(`export/ExportDialog.tsx`, 결정 0065).
  - 글, 인쇄, 캘린더 파일은 모두 `buildItinerary`의 결과로만 만든다. 이 함수에 `places`나 카카오 이동 시간을 넘기지 않는다. 내보낸 것은 저장이라 카카오 값을 넣을 수 없다(결정 0007). 사람이 적은 구간 시간(`legTimes`)은 넘긴다(결정 0104).
  - 인쇄 모양(`PrintSheet`)은 `body` 끝에 그린다. `export.css`가 인쇄할 때만 앱 대신 보여 준다.
  - 캘린더의 `UID`를 바꾸지 않는다. 바꾸면 전에 넣은 일정과 겹친다.
- 머리의 `여행 기록`도 권한과 상관없이 있다(`recap/RecapDialog.tsx`, 결정 0082).
  - 요약은 `recap/recap.ts`의 `buildRecap`이 `buildItinerary`의 결과로 만든다. 카카오 값은 들어가지 않는다. 정할 자리와 빈 Day는 뺀다.
  - 사진은 `TripServices.recapPhotos`가 찾는다. `realtime/pagePhotoFinder.ts`가 간 곳의 핀 페이지를 기기에 저장하지 않고 씨앗 없이 잠깐 열고, `collab/pagePhotos.ts`의 `pagePhotoIds`로 읽는다. 투표로 정한 자리는 정한 장소 핀의 페이지도 읽는다.
  - 찾을 핀은 `ready`가 된 뒤의 일정으로 한 번 정한다. 문서를 읽기 전의 빈 일정으로 찾으면 올린 기록의 사진이 빠진다. 다이얼로그를 닫으면 `AbortSignal`로 멈춘다.
  - 링크는 `TripServices.recapLink`로 만든 사람만 켜고 끈다. 견본은 둘 다 `null`이다.
  - 공개 페이지(`pages/RecapPage.tsx`)는 `getPublicRecap`만 부른다. 여행 문서와 실시간 서버에 잇지 않는다. 지도는 `map/kakaoRecapMap.ts`가 직접 핀만 그린다.
- 초대와 여행 관리(결정 0036)는 이렇게 한다.
  - 오른쪽 위 `초대`(만든 사람)나 `참여자`(다른 사람)로 초대 다이얼로그(`InviteDialog`, 시안 W05)를 연다.
  - 다이얼로그는 `components/Dialog.tsx`다. 가림막을 덮고, Esc와 바깥 누르기로 닫는다.
  - 만든 사람에게만 링크, 링크 새로 만들기·켜고 끄기, 내보내기, 여행 삭제가 있다. `TripView`가 초대 코드를 받으면 만든 사람으로 보고 `OwnerTools`(`tripManage.ts`)를 넘긴다.
  - 만든 사람은 링크 아래 `InviteShare`로 링크를 보낸다([결정 0107](../docs/decisions/0107-invite-qr-kakao-share-web-share.md)). `보낼 링크`에서 편집용과 보기용 중 하나를 고르고, QR 코드, 카카오톡, 공유하기가 모두 그 링크를 보낸다. 닫힌 링크는 고를 수 없고, 둘 다 닫히면 그리지 않는다.
    - QR 코드는 `invite/qrMatrix.ts`가 `lean-qr/nano`로 만들고 `invite/QrCode.tsx`가 SVG path 하나로 그린다. 링크를 바깥으로 보내지 않는다. `QrCode.tsx`와 이름이 대소문자만 다른 파일을 두지 않는다. Windows에서 같은 파일로 읽힌다.
    - 카카오톡은 `invite/kakaoShare.ts`가 카카오 JavaScript SDK를 SRI와 함께 불러와 `VITE_KAKAO_JS_KEY`로 시작한다. 지도 SDK와 다른 스크립트다. 다이얼로그를 열 때 미리 불러온다. 누를 때 불러오면 창이 팝업 차단에 걸린다. 키가 없거나 못 불러오면 단추만 빠진다.
    - 메시지는 텍스트 템플릿이다. 글은 `invite/inviteMessage.ts`가 만들고 200자를 넘으면 제목을 줄인다. 공유하기도 같은 글을 쓴다.
    - 메시지의 링크는 카카오 콘솔의 [웹 도메인]에 등록한 주소만 쓴다. `localhost`는 등록할 수 없어서 개발 서버에서 보낸 메시지는 링크가 빠질 수 있다. 링크는 운영 주소에서 확인한다.
    - 휴대폰 배치(`useIsMobile`)이고 `navigator.share`가 있으면 `공유하기`를 맨 위에 둔다. 닫으면(`AbortError`) 알리지 않는다. 데스크톱에는 공유하기가 없고 QR 코드를 늘 보여 준다. 휴대폰은 `QR 코드 보기`로 편다.
    - 휴대폰에서 초대 다이얼로그는 아래에 붙은 시트 모양이다(`.dialog.invite-dialog`, `sharing.css`).
    - SDK 판을 올리면 `KAKAO_SDK_INTEGRITY`를 새로 구한다. SDK가 부르는 주소가 바뀌면 CSP의 `form-action`, `connect-src`도 본다.
  - 참여자 줄은 `trip/members.ts`의 `buildMemberRows`로 만든다. 내보낸 사람(`removed`)은 빼고 나를 맨 앞에 둔다. 접속 여부는 접속 상태의 참여자 id(`useOnlineIds`)로 본다.
  - 내보내기와 여행 삭제는 한 번 더 묻는다. 여행을 지우면 이 기기의 토큰과 초대 코드를 지우고 첫 화면으로 간다.
  - 만든 사람이 아니면 다이얼로그 아래에 `여행에서 나가기`가 있다([결정 0085](../docs/decisions/0085-leave-trip-same-as-remove.md)). 한 번 더 묻는다. API는 `TripServices.leaveTrip`으로 부르고, 견본은 `null`이라 그리지 않는다. 저장본으로 열었을 때도 감춘다.
  - 흐름은 `TripView`의 `LeaveFlow`(`tripManage.ts`)다. 편집 권한이면 `synced`이고 `hasUnsent()`가 거짓일 때만 `나가기`를 누른다.
  - 나가면 `forgetJoinedTrip`(`offline/forgetJoinedTrip.ts`)으로 이 기기의 그 여행을 지운 뒤 첫 화면으로 간다. 이 기기 알림의 키도 지운다. 서버의 구독은 서버가 지운다. 여행 지우기와 탈퇴도 같은 함수를 쓴다. 이 기기에 여행의 값을 새로 두면 여기에 더한다.
  - 나가기를 부른 뒤 토큰이 거절되면(`rejectToken`) 입장 화면 대신 같은 일을 한다. 서버는 응답보다 연결 닫기를 먼저 보낼 수 있다.
  - 나간 사람은 다른 화면에서 내보낸 사람과 같다(`removed`).
  - 누가 나갔거나 내보내지면 실시간 서버가 상태 없는 메시지를 보낸다([결정 0091](../docs/decisions/0091-color-only-while-in-trip-and-participants-notice.md)). `TripView`는 `connection.subscribeNotices`로 `participants`를 받으면 참여자 목록을 다시 받는다. 메시지는 `realtime/serverNotice.ts`의 `parseServerNotice`로만 읽는다.
  - 남의 기기가 접속 상태에서 빠지는 것으로는 다시 받지 않는다. 탭을 닫거나 잠깐 끊겨도 빠진다. 문서를 다시 맞출 때는 한 번 받는다.
  - 다시 받기가 실패하면 `participantsStale`에 적어 두고, 화면으로 돌아올 때(`visibilitychange`)와 `online`에 다시 받는다. 메시지는 한 번만 온다.
  - 참여자 목록은 늦게 보낸 요청의 답을 쓴다(`keepNewest`). 첫 로드와 다시 받기가 요청마다 차례를 받는다. 첫 로드가 끝나기 전에 다시 받은 목록도 버리지 않는다.
  - 내보낸 사람의 화면은 실시간 서버가 문서 연결을 닫는다. 다시 인증할 때 `permission-denied`를 받아 토큰을 버린다. 입장 화면은 거절된 토큰의 참여자가 목록에 없으면 내보낸 사람으로 보고 "처음 왔어요"를 연다(`JoinRedirectState.rejectedId`).
  - 나간 사람과 내보낸 사람의 색은 새 참여자가 고를 수 있다(결정 0091). 입장 화면은 `COLOR_TAKEN`을 받은 색을 참여자 목록을 다시 받을 때까지만 쓰는 색으로 적어 둔다(`refusedColors`).
  - `TripView`는 참여자 목록을 받자마자 `trip/participants.ts`의 `grayOutGone`으로 `removed`인 사람의 색을 회색(`GONE_COLOR`)으로 바꾼다. 같은 색의 새 사람과 헷갈리지 않게 한다. 지난 사람의 색을 따로 그리는 곳을 만들지 않는다.
  - 참여자의 `removed`는 이름을 찾는 데만 쓴다. 참여자 목록과 아바타에서는 뺀다. 첫 화면의 초대받은 여행 카드와 저장된 여행 카드(`SavedTrips`)에서도 뺀다.
  - 참여자의 `role`은 편집 링크로 들어온 적이 있는지다([결정 0103](../docs/decisions/0103-participant-role-stored-raise-only.md)). 토큰의 권한이 아니다. 쓰기 막기는 그대로 내 토큰의 `role`로 한다.
  - 같이 가는 사람은 `trip/participants.ts`의 `isTraveler`로 가린다. 내보낸 사람과 `role`이 `VIEW`인 사람을 뺀다. `role`이 없으면(옛 API 서버, 이 기기의 저장본) 편집으로 본다. 사람 수를 세거나 고를 사람을 보여 주는 곳을 새로 만들면 이것을 쓴다.
  - 참여자 창은 `role`이 `VIEW`인 사람에게 `보기 전용`을 적는다.
- `TripMapScreen`이 문서, 접속 상태, 검색, 지도를 잇는다. 계산은 `pinViews.ts`, 구독은 `stores.ts`에 두고 테스트한다.
- 상태 표시는 이렇게 한다(결정 0037).
  - 연결 표시는 `connectionNotice.ts`가 정한다. 이어져 있거나 잇는 중이면 여행 카드의 딱지(`ConnectionBadge`. 이어져 있으면 낭독기만 읽는다), 끊기거나 문서를 못 열거나 거절되면 지도 위 가운데의 띠(`TripStatus`)다. 둘을 함께 보이지 않는다.
  - 띠에는 고친 내용이 어디에 남는지 적는다. 편집 권한이고 `localLoaded`면 "이 기기에 남아 있어요", 보기 권한이면 기기에 저장하지 않는다고 쓴다. `rejected`가 아니면 `지금 연결`을 둔다.
  - 보기 권한이면 지도 위 가운데에 "보기 전용으로 보고 있어요"를 띄우고, 아래 툴바(`보기`)에 `후보 보기`, `숙소`, `보드 보기`만 둔다. 핀 카드의 투표·확정 자리에는 보기 전용이라 할 수 없다고 적는다.
  - 빈 여행이면 시작 안내(`StartGuide`)를 띄운다. `emptyTrip.ts`의 `shouldShowStartGuide`가 정한다. 편집 권한, 핀 0개, 패널이 닫혀 있고, 장소를 검색하고 있지 않고, 이 화면에서 서버와 한 번이라도 맞췄을 때다. 기기 저장본만으로는 믿지 않는다. y-indexeddb는 저장본이 비어 있어도 다 읽었다고 알린다.
  - 상태 화면 CSS는 `tripMap/stateScreens.css`, 지도가 없는 상태 화면은 `pages/statePages.css`에 있다.
- 저장소는 `useSyncExternalStore`로 구독한다.
- 저장소는 구독할 때 다시 읽고, 처음 읽은 값과 다르면 알린다. 첫 렌더와 구독 사이에 서버 동기화가 들어올 수 있다.
- 남의 끌기·선택 저장소는 커서만 바뀌면 새 값을 만들지 않는다. 커서가 움직일 때마다 화면 전체를 다시 그리지 않는다.
- 핀 뷰는 이렇게 만든다.
  - 카카오 핀은 다시 찾은 위치에 그린다. 못 찾았으면 그리지 않고 후보 목록에만 둔다.
  - 남이 끄는 직접 핀은 `drag` 위치에 흐리게(`ghost`) 그린다. 카카오 핀의 `drag`는 무시한다.
  - 남이 고른 핀은 그 사람 색 테두리를 두른다. 같은 핀을 여럿이 골랐으면 clientId가 작은 기기의 색이다.
  - 끌 수 있는 핀은 편집 권한일 때의 직접 핀뿐이다.
  - 검색 결과는 점선 미리보기로 그린다. 이미 핀이 된 장소는 미리보기에서 뺀다. 미리보기는 누를 수 없고 키보드와 낭독기가 건너뛴다.
- 지도를 우클릭하거나 길게 누르면 그 자리에 직접 핀을 바로 만들고 카드를 연다. 검색 미리보기는 지운다.
- 지도는 여행을 열 때만 핀에 맞춘다. 서버와 문서를 맞추고 카카오 핀을 다 찾은 뒤에 한다.
  - 찾을 카카오 핀이 20개 넘게 남았고 자리를 아는 핀이 절반을 넘으면 먼저 한 번 맞춘다(`canFitEarly`). 다 찾으면 한 번 더 맞춘다(결정 0046).
  - 먼저 맞춘 뒤 사람이 지도를 누르거나 움직였으면 다시 맞추지 않는다. 핀을 끄는 중에 지도가 움직이면 엉뚱한 자리가 문서에 써진다.
  - 서버에 닿지 못하면 이 기기에 저장된 문서로 맞춘다.
  - 핀이 없으면 여행 지역을 검색해 그쪽으로 옮긴다.
- 핀을 끌기 시작하면 검색 미리보기를 지운다. 검색 결과를 띄운 채 옮긴 좌표는 저장할 수 없다(결정 0007).
- 핀 이름은 사람이 쓴 이름, 다시 찾은 이름, 검색어 순서로 쓴다. 이름이 없는 직접 핀은 "이름 없는 장소"다.
- 이름과 메모는 Enter를 누르거나 칸을 벗어날 때 한 번만 문서에 쓴다.
  - 고치는 동안에는 내 초안을 보여 준다. 남이 같은 칸을 바꿔도 초안과 포커스를 지킨다. 칸을 벗어나면 내 초안을 쓴다.
  - 고치지 않는 칸은 문서 값을 바로 보여 준다.
  - 입력칸의 `key`에 문서 값을 넣지 않는다. 값이 바뀔 때 칸이 새로 만들어져 초안과 포커스가 사라진다.
- 열어 둔 핀이 사라지면(남이 지움) 카드를 닫는다. 남이 되돌려 핀이 돌아와도 다시 열지 않는다.
- 되돌리기 단축키는 입력칸 밖에서만 받는다. `Ctrl+Y`도 다시 하기다. 대화상자가 열려 있으면 받지 않는다.
- 되돌리기가 효과 없이 끝나면 "다른 사람이 이미 바꾼 내용이라 그대로 뒀어요."를 잠깐 보여 준다.
- 문서나 접속 상태에서 목록에 없는 참여자 id를 처음 만나면 `onUnknownParticipant`를 부른다. `TripView`가 참여자 목록을 다시 받는다(결정 0008).
  - 받는 중에 온 요청은 끝난 뒤 한 번 더 받는다.
  - 받기가 실패하면 그 id를 다음 변경 때 다시 묻는다. 받아도 없는 id는 다시 묻지 않는다.
- 핀 카드에 넘기는 `findAddress`처럼 이펙트가 기대는 함수는 렌더마다 같아야 한다. 남이 핀을 끄는 동안 화면이 초당 20번까지 다시 그려진다.
- 접속 상태로 `participant`(연결 뒤 한 번)와 `selection`(카드를 열고 닫을 때)을 보낸다.
- 투표와 확정(F-12)은 이렇게 보여 준다.
  - 후보 탭은 확정 핀을 빼고 득표순이다(`buildCandidateRows`). 표가 같으면 만든 순서다. 아래에 Day를 정하지 않은 확정 장소를 둔다.
  - 득표 1위가 둘 이상이면 "동점이에요" 카드를 띄운다(`findTie`). 자동으로 정하지 않는다.
  - Day 탭에는 그 Day의 확정 장소가 순서대로 나온다.
  - 지도에서 후보는 이름표에 표 수를 붙이고, 동선에 든 확정 핀은 Day 색 번호, Day가 없는 확정 핀은 `#3B424D` 체크로 그린다.
  - Day 색은 `trip/dayColors.ts`에 있다. 시안은 Day 1~3만 정했고 Day 4부터는 참여자 색을 이어 쓴다.
  - 표가 있는 후보를 지울 때는 투표한 사람을 보여 주고 한 번 더 묻는다. 묻는 동안 표가 모두 취소되거나 확정되면 묻지 않은 상태로 돌아간다.
  - 표와 확정에 나온 참여자 id도 `onUnknownParticipant`로 목록을 다시 받게 한다.
  - 투표 마감(결정 0097)은 후보 탭 맨 위와 자리 칸(`SlotCandidates`)의 `VoteEndBox`에서 정한다. 장소 카드는 보기만 한다.
    - 장소가 따르는 마감은 `voteEndViews.ts`의 `placeVoteEnds`가 셈한다. 자리의 후보는 자리의 마감, 그 밖은 후보 목록의 마감이다.
    - 지도 화면은 `useVoteCut`(`useVoteClock.ts`)으로 마감 시각이 지날 때만 다시 그린다. 1분마다 바뀌는 남은 시간은 `VoteEndBox` 안에서만 구독한다.
    - 마감된 장소는 `voteRow`가 쓰지 않는다. 단추(`VoteButton`의 `ended`)와 단축키 V도 그 길을 지난다. 새로 투표하는 자리를 만들면 `voteEnded`를 넘긴다.
    - 마감 시각의 글과 칸 값은 `trip/voteEnd.ts`가 여행지 시간대로 만든다. 시험은 화면의 `now`를 바꿔 끼우고 `visibilitychange`로 다시 세게 한다.
- 핀 댓글은 이렇게 보여 준다(결정 0059).
  - 핀 카드의 `PinComments`에서 읽고 쓴다. 입력칸은 숙소 메모 칸처럼 한 줄 값의 `textarea`다. Enter가 쓰기다. 한글 조합 중의 Enter도 같다.
  - 읽은 댓글은 `commentsSeen.ts`가 `tripcanvas.commentsSeen.{여행 id}`에 댓글 id만 적는다. 문서와 접속 상태에 쓰지 않는다. 여행을 지우거나 여행에서 나가면 키도 지운다.
  - 카드가 열려 있고 탭이 보일 때만 읽은 것으로 적는다. `onSeen`은 렌더마다 같은 함수여야 한다.
  - 쓰다 만 글은 `createCommentDrafts`가 화면 메모리에 핀마다 둔다. 카드를 닫았다 열어도 남는다.
  - 목록의 개수는 `countComments`로 한 번 세어 행에 넣는다(`PinRow.comments`). 그리는 것은 `CommentCountText`다.
  - 댓글이 있는 핀은 확정한 장소라도 지우기 전에 묻는다.
  - `@`를 치면 입력칸 위에 참여자 목록을 띄운다. 입력칸에는 `@이름`이 보이고, 고른 사람은 따로 든다. 보낼 때와 쓰다 만 글을 둘 때 `encodeMentions`로 문서 모양으로 바꾼다.
- 새 소식은 아바타 옆의 종(`NewsBell`)으로 `NewsPanel`을 연다(결정 0067). 문서에 쓰지 않는다.
  - `newsEvents.ts`의 `readNews`가 남이 한 일을 읽고 `groupNews`가 묶는다. 글과 날짜는 `newsText.ts`가 만든다. 사람과 시각이 있는 값을 문서에 새로 두면 여기에 더한다.
  - 본 소식은 `newsSeen.ts`가 `tripcanvas.newsSeen.{여행 id}`에 해시로 적는다. 이름과 글은 적지 않는다. 여행을 지우거나 여행에서 나가면 키도 지운다.
  - 처음의 기준, 보는 동안 들어온 것, 패널을 연 동안의 새것 표시는 `useNews.ts`가 맡는다.
  - `readNews`는 저장소의 값이 바뀔 때만 부른다. 접속 상태로 바뀌는 값을 넘기지 않는다.
  - 나를 부른 댓글은 `mention` 소식이다. 패널은 `partitionMentions`로 새것 가운데 맨 위에 따로 모은다.
  - 보낸 돈(결정 0100)은 `payment`(적음)와 `received`(받았다고 함) 소식이다. 받은 사람이 직접 적은 기록은 `payment` 하나다. 누르면 `onLedger`로 가계부를 연다. 글의 "나"는 `NewsNames.meId`로 가린다.
- 지운 장소(결정 0078)는 새 소식 패널의 `지운 장소 보기`나 "지웠어요" 줄로 `DeletedPanel`을 연다. 글은 `deletedViews.ts`가 만든다. 되살리기는 `synced`일 때만 누른다. 이름은 사람이 쓴 이름이나 검색어다. `pinLabel`을 쓰지 않는다.
- 붙여넣기(F-11)는 툴바의 `붙여넣기`로 오른쪽 패널을 연다(결정 0024).
  - 상태는 `pasteReview.ts`에 있다. 패널을 닫아도 확인 중인 줄을 지킨다. 할 일이 남지 않은 결과(`isPasteDone`)면 다시 열 때 입력칸부터 보여 준다. 여는 자리는 모두 `openPaste`를 부른다.
  - 글 길이와 후보 수는 `places/pastedText.ts`의 `pasteProblem`으로 보내기 전에 막는다. 서버와 같은 방법으로 센다.
  - 넣기는 `collab/candidates.ts`의 `addCandidates`로 한 트랜잭션에서 한다. 같은 카카오 장소의 핀이 있으면 "이미 있음"이다.
  - 카카오 핀의 검색어는 결과를 찾은 검색어(`row.searched`)다. 입력칸 글이 아니다. 지역이 앞에 붙을 수 있다.
  - 결과가 여럿이어도 여행 지역 안에 이름이 같은 곳이 하나면 바로 고른다(`placeByName`, `row.byName`).
  - `지도에서 직접 찍기`를 고른 동안의 우클릭은 그 줄의 자리가 된다. 지도의 미리보기를 지우고 찍는다.
  - 줄의 `지도`는 `onViewPlace`, 여럿 가운데 고르기는 `onFocusPlace`다. 휴대폰에서 `지도`는 패널을 가리고 그 자리를 보여 준다(결정 0086).
  - 링크 사진은 `referrerPolicy="no-referrer"`로 그린다. 원본 링크와 사진 주소는 `isWebUrl`을 지난 값만 쓴다.
  - 견본 여행(`services.preview`가 null)이면 글 붙여넣기 자리에 쓸 수 없다고 알리고, 사진으로 넣기는 그대로 둔다.
- 사진으로 넣기(결정 0076, 0084)는 붙여넣기 패널 아래의 `PhotoPick`, 확인은 `PhotoReviewStep`(`PhotoStep.tsx`)이다.
  - 읽기는 `photos/photoExif.ts`의 `readPhotoFile`이다. 파일 앞 256KB를 읽는다. 사진을 서버로 보내거나 저장하지 않는다. 바이트를 어디서 가져올지는 `readPhotoBytes(크기, 읽기)`로 바꿔 끼운다(공유받은 사진).
  - HEIC·HEIF·AVIF는 `heifSteps`가 상자를 따라가 `meta`의 `iinf`·`iloc`에서 Exif 항목을 찾는다. 앞부분 밖이면(삼성) 상자 머리, `meta`, Exif 자리만 더 읽는다. 통째로 읽지 않는다.
  - `heifSteps`는 읽을 범위를 내놓는 생성기다. 시험은 `readPhotoMeta`(가진 바이트만), 화면은 `readPhotoFile`(`Blob.slice`)로 돌린다.
  - 읽은 HEIC(`heif`)는 JPEG와 같이 센다. 따라가지 못한 HEIC(`heif-unread`)만 따로 알린다.
  - 알리는 글은 `photoNotes(state, source)`가 고른다. 공유받은 사진(`source="share"`)은 고른 적이 없어서 JPEG로 바꿔 고르라고 하지 않고 여행 화면에서 검색해 넣으라고 한다(결정 0091).
  - 묶기와 거르기는 `photos/photoSpots.ts`의 `sortPhotos`, 상태는 `photos/photoReview.ts`다. 패널을 닫아도 확인 중인 줄을 지키고, 다 넣었으면(`isPhotoDone`) 다시 열 때 고르기부터 보여 준다.
  - 넣기는 `addCandidates`로 직접 핀을 한 트랜잭션에서 쓴다. 넣지 않은 자리는 `photo:{key}` 미리보기로만 그린다.
  - 주소는 `findAddress`로 보여 주기만 한다. 찍은 시각과 사진 수는 문서에 쓰지 않는다.
  - 시험용 위치 든 JPEG 조각은 `src/test/exifJpeg.ts`, HEIC 조각은 `src/test/exifHeif.ts`의 `heifWithExif`(iloc 판, 아이폰·삼성 순서, idat, 조각 수를 고른다)다.
- 왼쪽 일정 패널(결정 0070)은 1100px 이상에서 화면에 붙고, 그보다 좁으면 카드로 뜬다.
  - 붙인 너비는 `.trip-screen`의 `--dock`, 일정 패널을 피한 자리는 `--card-edge`다. 지도 위에 새로 띄우는 것은 화면이 아니라 이 값으로 자리를 잡는다. 가운데는 `calc(50% + var(--dock) / 2)`다.
  - 탭은 `TripTabs`, 탭 번호는 `tabKeys.ts`다. `ALL_TAB`은 `전체`, `CANDIDATES_TAB`은 후보다. `전체`이면 `focusDay`가 null이라 지도에 모든 선과 핀을 그린다.
  - `전체`는 `TripOverview`가 Day마다 `DayRoute`의 `compact`로 그린다. 화면 높이를 쓰는 조절 단추는 Day 탭에만 둔다.
  - `TripOverview`에는 모든 Day의 구간을 `useTravelTimes`에 넘긴다. 일부만 넘기면 빠진 구간이 기다리는 줄에서 사라진다.
  - `장소 넣기`를 누른 Day는 `addDay`다. 검색을 비우거나 탭을 바꾸면 null로 돌린다.
- 날짜별 동선(F-07)은 이렇게 보여 준다.
  - Day 탭은 줄 사이에 구간 직선 거리, 맨 아래에 합을 적는다(`DayRoute`, `routeViews.ts`의 `dayLegs`). 위치를 모르는 핀은 건너뛰고 앞뒤를 잇는다.
  - 거리는 `geo/distance.ts`가 하버사인으로 잰다. km로 소수 한 자리까지 쓴다. 이동 시간은 아래 '구간 이동 시간'을 본다.
  - 편집 권한이면 줄의 손잡이를 끌어 순서를 바꾼다. 손잡이에서 위·아래 화살표로도 한 칸씩 옮긴다. 옮긴 뒤 포커스를 그 손잡이로 돌려놓는다.
  - 후보 탭의 Day가 없는 확정 장소는 Day 탭으로 끌어 넣는다. Day 목록의 줄을 후보 탭에 놓으면 Day가 빠진다.
  - 끄는 동안은 `useRouteDrag`의 화면 상태로만 둔다. 문서와 접속 상태에 쓰지 않는다. 놓을 자리는 `routeDrag.ts`의 `findDropTarget`이 `data-route-list`, `data-route-row`, `data-drop-day`, `data-drop-unscheduled`로 찾는다.
  - 누른 뒤의 포인터 이벤트는 창에서 받는다. 끄는 사이 남이 그 줄을 옮겨 손잡이가 사라져도 손을 떼면 끝난다. Esc는 끌기만 취소하고 카드를 닫지 않는다.
  - 놓을 때의 문서를 기준으로 쓴다. 끌기를 시작할 때의 Day는 보지 않는다(결정 0025).
  - 지도는 Day마다 Day 색 선으로 잇는다(`buildRouteLines`). Day를 고르면 그 Day의 선만 두께 4로 그린다. 후보 탭과 전체 탭이면 모두 두께 3에 투명도 0.8이다.
  - Day를 고르면 핀도 그 Day의 것만 그린다(결정 0071). 거르는 것은 `pinViews.ts`의 `dayFilter`다. 카드를 연 핀처럼 지금 보고 있는 것은 `watchedPins`가 남긴다. 지도에 장소를 보여 주는 화면을 새로 만들면 여기에 더한다.
  - 탭을 누르면 `chooseTab`이 지도도 맞춘다. Day는 `move.toDay`, 전체는 `move.toAll`이다. `toDay`로 맞춘 자리는 카카오 좌표에서 나온 값이라 접속 상태로 보내지 않는다.
  - 이름표(`.map-pin-label`)는 늘 DOM에 있고 CSS가 감춘다. 시험에서 글이 있다고 화면에 보이는 것은 아니다.
  - `전체`와 `후보`에서는 화면에서 겹치는 후보와 숙소 후보를 숫자 동그라미(`.map-cluster`)로 묶는다(결정 0074). 동선 번호, Day가 없는 확정 핀, 정한 숙소, `watchedPins`의 핀, 연 카드, 남이 끄는 핀, 미리보기는 묶지 않는다. 묶인 핀은 `[data-pin-id]` 요소가 없다.
  - 묶음을 누르면 `openCluster`가 `move.toDay`로 묶인 핀이 보이게 맞춘다. 비울 자리는 `chooseTab`과 같다.
  - 목록 줄과 지도 핀은 마우스와 키보드 초점으로 잇는다(결정 0073). 올린 핀 id는 `pinLink.ts`의 `createPinLink` 저장소에만 둔다. 문서와 접속 상태에 쓰지 않는다.
    - `TripMapScreen`은 이 값을 구독하지 않는다. `PinLayer`의 `linked`가 핀 요소에 `map-pin--linked`만 붙이고, 줄은 `LinkedRow`가 `PinLinkContext`로 구독해 `data-linked`를 붙인다.
    - 지도 핀을 가리키는 목록 줄은 `li` 대신 `LinkedRow`로 그린다. 새 목록을 만들면 여기에 더한다.
    - 마우스(`pointerType`이 `mouse`)와 `:focus-visible`만 본다. 손가락으로 누른 것은 잇지 않는다.
    - 지도에서 핀을 누르면 `revealLinkedRow`가 그 줄이 보이지 않을 때만 목록을 민다. 휴대폰은 카드를 닫아 시트가 보일 때 민다.
- 보드 보기(F-07, W41)는 툴바의 `보드 보기`로 연다. 데스크톱에만 있다(결정 0038).
  - `TripBoard`가 지도를 덮는다. `.trip-screen`의 `data-view="board"`가 지도를 `visibility: hidden`으로, 여행 카드를 `display: none`으로 숨긴다. 둘 다 DOM에는 남는다. CSS는 `board.css`다.
  - 놓은 자리의 뜻은 `boardViews.ts`의 `boardDrop`(끌기)과 `sideStep`(키보드)이 정한다. 문서에는 `moveStop`, `placePin`, `setPinDay(null)` 가운데 하나를 한 번 부른다.
  - 확정할지 옮길지는 `dropEffect`가 정한다. 끌기를 시작할 때 후보였던 카드만 확정한다. 확정 장소를 끄는 사이 남이 되돌렸으면 쓰지 않는다.
  - 화면에서 Day가 없는 장소를 후보 칸에 놓으면 쓰지 않는다. `setPinDay(null)`은 기간 밖 Day의 항목도 지우기 때문이다.
  - 끌기는 `useRouteDrag`를 같이 쓴다. `grip`은 손잡이, `card`는 카드 전체다. `card`는 마우스만 받고, 끌기로 정해진 뒤에 포인터를 잡는다. 먼저 잡으면 카드 안 단추가 click을 받지 못한다.
  - 놓을 자리 찾기도 같다. Day 칸 전체에 `data-route-list`, 카드에 `data-route-row`, 후보 칸에 `data-drop-unscheduled`를 붙인다.
  - 가장자리 밀기는 `useEdgeScroll`이 한다. 목록이 밀리면 `useRouteDrag`가 놓을 자리를 다시 찾는다.
  - 숙소 카드에는 손잡이와 끌기를 두지 않는다. 시작·끝 숙소는 `dayPlan`으로 계산한다.
  - 붙여넣기의 `지도에서 직접 찍기`와 장소 위치 보기는 지도 보기로 바꾼다.
- 숙소 후보 비교(F-13)는 툴바의 `숙소`로 오른쪽 넓은 패널(`LodgingPanel`)을 연다(결정 0027).
  - 줄은 `lodgingViews.ts`의 `buildLodgingRows`로 만들고 `sortLodgingRows`로 득표순, 가격순, 동선 거리순으로 정렬한다. 값이 없는 줄은 맨 뒤다.
  - 동선 중심은 숙소가 아닌 확정 장소의 평균이다(`routeCenter`). 지도에 고를 수 없는 점(`CENTER_PIN_ID`)으로 그린다.
  - 가까운 역은 패널을 열 때 숙소 위치마다 부르고 패널의 메모리에만 둔다. 문서와 브라우저 저장소에 쓰지 않는다.
  - 해외 여행의 가까운 역은 `TripServices.nearestStation`이 `/api/places/world/nearest-station`(Photon, OpenStreetMap)을 부른다([결정 0106](../docs/decisions/0106-overseas-nearest-station-photon-railway.md)). 서버가 간격을 두고 부르므로 한 번에 하나씩 보낸다(`createLimiter(1)`). 표 아래에 `stationSource`(출처)를 적는다. 국내와 견본은 `null`이라 적지 않는다.
  - 1박 가격과 메모 칸은 이름 칸과 같은 초안 규칙을 따른다. 초안은 입력할 때만 만든다. 포커스만 왔다 가면 쓰지 않는다.
  - 메모 칸은 `textarea`지만 값은 한 줄이다. 화면에서만 줄을 바꾸고, Enter는 줄바꿈이 아니라 쓰기다. 한글 조합 중의 Enter도 같다.
  - 보기 권한이면 가격과 메모를 입력칸이 아니라 글로 그린다.
  - 확정은 밤 체크 칸에서 고른다. 모든 밤이 기본이고, 다른 숙소가 있던 밤은 바뀐다고 알린다.
  - 밤 고르기는 표 위에 열리고 초점을 받는다. 닫으면 연 버튼으로, 확정하면 그 숙소의 줄로 초점을 돌려준다(`data-nights-opener`). Esc는 밤 고르기만 닫는다.
  - 칸 너비와 카드 배치는 `lodging.css`가 창이 아니라 패널 너비(`@container lodging`)로 정한다. 740px보다 좁으면 카드다. 반경 안 장소 수 칸(결정 0080)을 더하며 660에서 올렸다. 누르는 영역 44px만 `@media (max-width: 767px)`다. 카드일 때는 `display: block`이라 낭독기가 표로 읽도록 표의 `role`을 직접 적는다.
  - `확정`과 `확정 되돌리기`는 투표 칸에 있다. 카드에서는 표 수, 투표, 아바타와 한 줄에 선다(M08). 칸 너비는 "확정 되돌리기"가 한 줄에 드는 만큼이다.
  - "숙소 링크 붙여넣기"는 붙여넣기 패널을 카테고리 숙소로 연다(`PastePanel`의 `category`).
  - "지도에 숙소만 보기"는 화면 상태다. 패널을 열면 켠다.
  - 숙소 반경 원(결정 0080)도 화면 상태다. `lodgingViews.ts`의 `lodgingCircles`가 그릴 원을, `buildLodgingRows`의 `nearbyCount`가 원 안 확정 장소 수를 셈한다. 걸음은 `LODGING_RADII`(10·15·20분 = 직선 800m·1.2km·1.6km)이고 처음은 15분, 모두에 옅게다.
  - 고른 숙소는 비교표 줄에서 정한다. 마우스는 올린 동안, 손가락은 누른 줄, 키보드는 초점이 든 줄이다(`onFocusRow`). 이동 시간 API는 부르지 않는다.
  - Day 탭은 `routeViews.ts`의 `dayPlan`·`planLegs`로 시작·끝 숙소와 구간 거리를 넣는다. 지도 선(`buildRouteLines`)도 같다. 시작과 끝이 같은 숙소이고 장소가 없는 Day는 끝을 넣지 않는다.
  - 지도에서 확정된 숙소는 검은 동그라미(`stay`), 후보는 검은 테두리 동그라미(`lodging`), 탈락한 숙소는 흐리게 그린다.
- 정할 자리와 '정할 것' 목록(결정 0062)은 `decisions.ts`가 계산한다. 자리 카드와 `DecisionPanel`이 `SlotCandidates`를 함께 쓴다. 후보를 넣거나 정하는 화면은 여기 한 곳만 고친다.
  - 정하지 않은 자리는 `isOpenSlot(pin)`으로 가린다. 위치가 없는 것이 맞으므로 "위치를 찾지 못함"을 적지 않는다.
- 준비물 목록(결정 0060, 0098)은 툴바의 `준비물`로 `PackingPanel`을 연다. 묶음과 안내 글은 `packingViews.ts`가 만든다.
  - `묶음별`(`buildPackingSections`)과 `사람별`(`buildPackingGroups`) 보기가 있다. 목록에 처음 준비물이 보일 때 묶음이 있으면 묶음별로 연다. 보기는 화면 상태다.
  - 내보낸 사람이 맡은 것은 `buildPackingGroups`가 맡은 사람 없음으로 계산한다. 문서는 고치지 않는다.
  - 각자 챙길 것의 인원과 맡은 사람 고르기는 `isTraveler`로 센다. 보기 권한인 사람에게 이미 맡긴 것은 고르기 칸이 지금 값을 따로 보여 준다.
  - 초안은 줄이 아니라 패널에 둔다. 맡은 사람, 묶음, 순서가 바뀌면 줄이 옮겨 가며 새로 그려진다. 옮긴 뒤 초점은 패널의 `refocus`가 `data-packing-text`, `data-packing-move`로 찾아 돌려놓는다.
  - 여러 줄 붙여넣기는 `parsePackingLines`가 읽는다. 글머리표를 떼고 글 끝의 `x3`·`3개`를 개수로 읽는다. 한 줄 넣기도 `parsePackingLine`을 지난다.
  - `위로`, `아래로`는 묶음별로 볼 때만 고치기 안에 둔다. 사람별 보기의 이웃은 문서의 이웃이 아니기 때문이다.
  - 지운 뒤의 `되돌리기`는 여행 문서의 되돌리기 한 단계다. `observeLocalChanges`로 이 기기의 다른 변경을 보면 치우고, 누를 때 `undo.lastStep()`이 그 지우기인지 다시 본다. 다른 것을 되돌리지 않게 한다.
- 공동 가계부(결정 0064)는 툴바의 `가계부`로 `LedgerPanel`을 연다. 보여 줄 글, 정산 글, 입력칸 규칙은 `ledgerViews.ts`에 있다.
  - 줄은 적은 순서의 거꾸로다. 남이 무엇을 바꿔도 줄이 옮겨지지 않아서 초안을 줄 안에 둔다.
  - `모두`와 고를 사람은 `activePeople`(`isTraveler`)이다. 내보낸 사람과 보기 권한인 사람은 그 줄에 이미 적혀 있을 때만 `personOptions`의 맨 뒤에 나온다.
  - 금액 칸은 숫자와 쉼표만 있을 때 쉼표를 다시 넣는다. `-`나 `.`은 말없이 빼지 않고 오류로 알린다. 소수 단위가 있는 통화만 `.` 하나를 받는다.
  - 통화(결정 0094)는 금액 칸 옆에서 고른다. 처음 값은 `trip/currencies.ts`의 `countryCurrency(여행 나라)`다. 목록은 `currencyOptions`, 글은 `trip/moneyText.ts`(`moneyText`, `rateText`, `parseRate`)가 만든다. 화면 글의 금액은 `Intl.NumberFormat("ko-KR")`의 기호를 쓴다(`JP¥4,800`).
  - 환율은 `TripServices.exchangeRate`로 받고 `rateBook.ts`가 화면 메모리에 한 시간 둔다. 견본은 지어낸 고정 값(`demoExchangeRate`)이다. 폼을 열 때와 통화를 바꿀 때만 부른다. 사람이 환율 칸을 고친 뒤에 늦게 온 값은 버린다. 못 받으면 `lastRate`로 이 여행에서 마지막에 쓴 환율을 넣는다.
  - 엔, 동, 루피아의 환율 칸은 100단위다(`rateUnit`). 문서에는 1단위 값을 쓴다.
  - 예산(결정 0099)은 `LedgerBudget.tsx`, `목록 · 통계`의 통계는 `LedgerStats.tsx`가 그린다. 글과 막대 길이는 `ledgerStatsViews.ts`가 만든다. 금액 칸은 `AmountInput.tsx`를 같이 쓴다.
  - 예산 폼은 연 때의 예산을 같이 둔다. 저장할 값은 `budgetToSave(연 때, 폼 값)`이 고른다. 같으면 쓰지 않는다.
  - `목록 · 통계`는 화면 상태다. 문서와 접속 상태에 쓰지 않는다.
  - 정산 줄의 `보냈어요`(받는 사람이 나면 `받았어요`)는 `LedgerActions.pay`로 그 줄의 금액 그대로 적는다(결정 0100). 묻지 않고 적고 `되돌리기`를 보여 준다. 되돌리기는 지우기와 같은 `undoRemove`다.
  - 보낸 돈 목록은 정산 아래다. 받은 사람이 나이고 확인 전이면 `받았어요`와 `안 받았어요`(지우기)를, 아니면 `지우기`를 둔다. 줄 글은 `ledgerViews.ts`의 `buildLedger`가 만든다.
  - 쓴 돈이 없어도 보낸 돈이 있으면 정산을 보여 준다. 돌려받을 줄이 있을 수 있다.
- 키보드 초점은 이렇게 옮긴다.
  - 지도 위에 여는 패널은 `FocusPanel`로 감싼다. 열면 패널이 초점을 받고, 닫으면 연 단추로 돌아간다. 카드에서 페이지로 넘어가도 처음 연 단추를 기억한다. 연 단추가 없으면 여행 카드로 간다(`panelFocus.ts`).
  - 초점이 패널 안에 있었을 때만 돌려준다. 남이 핀을 지워 카드가 닫혀도 쓰던 칸에서 초점을 뺏지 않는다.
  - 누른 단추가 사라지고 확인 칸이 나오는 자리는 `components/useFocusHandoff.ts`를 쓴다. 다음에 초점을 받을 요소에 `data-focus-next`를 붙인다.
  - `Dialog`는 열려 있는 동안 Tab을 안에서만 돌린다.
  - 전체, Day, 후보 탭은 왼쪽·오른쪽 화살표와 Home, End로 옮긴다(`tabKeys.ts`). Tab은 고른 탭에만 멈춘다.
  - 폼을 보냈는데 틀린 칸이 있으면 첫 칸으로 초점을 옮긴다(`TripForm`, `JoinPage`).
- 한 글자 단축키(결정 0057)는 데스크톱에만 있다.
  - 키는 `shortcuts.ts`의 표에만 적는다. 키 받기(`useShortcuts.ts`), 도움말(`ShortcutHelp.tsx`), 툴팁이 이 표를 읽는다.
  - 새 키는 화면의 단추가 부르는 함수를 그대로 부른다. 문서를 쓰는 새 길을 만들지 않는다.
  - 들을 때인지는 `shortcutKeys.ts`의 `hearsSingleKey`, 어느 글자인지는 `keyChar.ts`의 `keyChar`로 본다. `event.key`를 바로 견주지 않는다. 한글을 켜 두면 `ㅍ`이나 `Process`로 온다.
  - 켜고 끄는 설정은 `shortcutSetting.ts`다. 표 밖에서 한 글자 키를 받는 코드도 `singleKeysOn()`을 먼저 본다.
- 같은 글의 단추가 줄마다 있으면 `aria-label`에 장소 이름을 앞에 붙인다(예: `국제시장 다시 찾기`). 보이는 글을 그대로 담는다.
- 투표 단추는 `VoteButton` 하나를 쓴다. 후보 목록, 핀 카드, 숙소 비교가 같은 모양이다.
- 사람이 쓴 이름과 단추가 한 줄에 서면 `row spread head-row`를 쓴다. 띄어쓰기 없는 긴 이름은 줄을 바꾸고 단추를 밀어내지 않는다.
- 지도 위에 뜬 것은 서로 덮지 않는다. 띠가 떠 있는 동안 오른쪽 패널이 내려가고(`--push-banner`, `--push-bar`), 여행 카드와 패널은 아래 툴바 위에서 끝난다.

## 해외 여행 (결정 0087, 0088)

- 여행의 나라는 `trip/countries.ts`의 `tripCountry(trip)`로 읽는다. 값이 없거나 `KR`이면 국내 여행이다. 해외인지는 `isOverseas`다.
- `TripMapScreen`이 처음 그릴 때 나라로 고른다. 지도(`loadWorldMap`, `loadKakaoMap`), 서비스(`createApiServices(…, country)`), 지역(`createWorldArea`, `createTripArea`), 카카오 핀 다시 찾기(해외면 `NO_KAKAO_SEARCH`)다. 나라가 바뀌면 `TripView`가 `key`로 화면을 새로 만든다.
  - 되돌리기는 `TripView`가 연결마다 만들어 `undo`로 넘긴다. 화면을 새로 만들어도 되돌리기 단계가 이어진다. 화면에 새로 두는 상태는 나라가 바뀌면 사라진다.
- 해외 지도는 `map/worldMapView.ts`다. 레벨은 `20 - 확대`다. MapLibre의 워커는 `setWorkerUrl`로 우리 주소에서 내준다. 해외 여행을 열 때만 `loadWorldMap.ts`가 불러온다.
- MapLibre CSS는 지도 상자에 `position: relative`를 준다. 나중에 불러와져 `.map-box`의 `absolute`를 덮으면 상자 높이가 0이 되어 지도가 빈 화면이다. `map.css`의 `.map-box.maplibregl-map`이 막는다. jsdom과 헤드리스 시험은 이것을 잡지 못한다. 지도 CSS를 고치면 브라우저로 해외 여행을 열어 본다.
- 지도 스타일 주소(`WORLD_MAP_STYLE`)를 바꾸면 `infra/nginx/nginx-start.sh`의 `connect-src`도 바꾼다.
- 해외 검색은 `places/worldPlaceSearch.ts`다. 결과의 `Place`는 `osm`(OSM id)과 `countryCode`가 있고 `placeId`가 OSM id다. 한 쪽뿐이다.
- 검색 결과로 핀을 만들 때는 `places/placePin.ts`의 `placePinInput`을 쓴다. 해외 장소는 위치, 이름, `osm`을 단 직접 핀이고 검색어를 남기지 않는다. 카카오 장소는 카카오 핀이다.
- 같은 장소인지는 `collab/pins.ts`의 `pinPlaceKey`(핀)와 `newPinPlaceKey`(넣을 입력)로 본다. 카카오 장소 id와 OSM id는 겹치지 않는다.
- 핀 카드, 핀 페이지, 오늘 모드는 `tripMap/overseasContext.ts`의 `useOverseas()`로 해외 여행인지 안다. 링크는 `pinPage/pageFacts.ts`의 `pinMapLink`와 `trip/mapLinks.ts`가 고른다. 직접 핀은 구글 지도, 카카오 핀은 카카오맵이다.
- 카카오에만 있는 기능은 해외 여행에서 이렇게 한다.
  - `TripServices`의 `travelTime`이 `null`이다. 이동 시간 단추는 그리지 않는다. 사람이 적는 구간 시간은 국내와 같다(결정 0104).
  - 숙소 비교의 가까운 역은 카카오 대신 OpenStreetMap으로 찾는다(결정 0106, 위 '숙소 후보 비교').
  - 붙여넣기는 `kakaoLinks: () => false`로 카카오맵 링크도 적은 이름으로 찾는다.
  - 사진으로 넣기는 `anywhere`로 한국 밖 사진도 받는다.
  - 오늘 모드는 네이버 지도 링크를 감춘다.
- 공유받기는 고른 여행의 나라로 검색을 고른다(`createCountrySearch`). 나라가 바뀌면 고른 장소도 버리고 다시 찾는다.
- 여행 기록 공개 페이지는 `recap.country`가 국내가 아니면 `map/worldRecapMap.ts`로 그린다.
- 공개 Photon 서버는 한국어 이름을 모른다. 한글이 든 검색어는 `WorldSearchApi.searchKorean`(`/api/places/world/korean-search`, Nominatim)으로 찾는다([결정 0096](../docs/decisions/0096-korean-overseas-search-nominatim.md)).
  - 판단은 `hasHangul`(`places/worldPlaceSearch.ts`)이다. `createWorldPlaceSearch`가 한국어 검색을 한 번에 하나씩 보낸다. 서버가 1초에 한 번씩만 부르기 때문이다.
  - **한국어 검색은 칠 때마다 부르지 않는다.** 공급자가 자동 완성을 막는다. 검색칸은 `createPlaceSearchBox(area, { manual: hasHangul })`로 만들어 한글이면 `ready`에 두고, `검색` 단추나 Enter(`submit()`)로만 찾는다. 칠 때마다 찾는 검색칸을 새로 만들면 같은 옵션을 넘긴다.
  - 503 `WORLD_SEARCH_BUSY`는 "한국어 검색을 찾는 사람이 많아요"로 알린다.
- 해외 장소 검색으로 넣은 핀(`osm`)은 OpenStreetMap의 영업시간, 전화, 웹사이트를 보여 준다([결정 0105](../docs/decisions/0105-osm-place-details-nominatim-lookup.md)).
  - 값은 `TripServices.placeDetails`(`GET /api/places/world/details`)로 받는다. 국내와 견본은 null이다. 저장본으로 열었으면 부르지 않는다.
  - 여행 화면마다 `places/placeDetails.ts`의 저장소 하나가 메모리에 둔다. 같은 차례에 바란 장소를 50곳씩 묶어 한 번에 한 요청만 보낸다. 문서, 접속 상태, 기기 저장소에 쓰지 않는다.
  - 화면에서는 `tripMap/placeHours.ts`의 `usePlaceFacts(osm)`로 읽는다. 값은 `TripScreenContexts`가 준다. 핀 카드(`OsmFacts`)와 동선 줄(`StopHours`)이 쓴다.
  - 영업시간 글은 `trip/openingHours.ts`가 opening_hours.js(LGPL-3.0, 정확한 버전 고정)로 읽는다. `loadHoursParser`가 필요할 때만 따로 불러온다. 서비스 워커는 이 묶음을 미리 받지 않는다(`vite.serviceWorker.ts`의 `NETWORK_ONLY`).
  - 시각은 그 Day의 자정부터 센 분이다. 기기 달력의 그 날짜로 묻고 날짜 차이와 시·분만 읽는다. 여행지 시간대로 바꾸지 않는다. 해와 달린 글은 세지 않는다.
  - 동선 줄의 경고는 `scheduleTexts`의 `visits`(도착과 출발)와 `hoursWarning`으로 만든다.
  - 출처 "© OpenStreetMap 기여자"를 핀 카드에 꼭 둔다.
- 해외 지도 시험은 `vi.mock("maplibre-gl")`로 가짜 지도를 넣는다(`map/worldMapView.test.ts`). 여행 화면 시험은 국내와 같이 `fakeMapLoader()`를 넘긴다(`TripMapScreen.overseas.test.tsx`).

## 여행 복사 (`src/tripCopy/`)

자세한 이유는 결정 0079에 있다.

- 여행 설정(만든 사람)과 내 여행 목록 카드 아래의 `복사해서 새 여행`이 `CopyTripDialog`를 연다. 폼은 `TripForm`이다.
- 복사할 문서는 서버와 맞춘 뒤에만 쓴다(`CopySource`). 여행 화면은 `everSynced`, 내 여행 목록은 `ListCopyDialog`가 그 여행에 따로 연결해 본다.
- `copyTrip`이 복사할 여행을 다시 받고(`loadSourceTrip`), 새 여행을 만들고, 새 토큰의 참여자 id로 복사본을 지어 `tripcanvas.copy.{새 여행 id}`에 둔다. 그다음 새 여행으로 간다. 옛 문서의 Day는 다시 받은 기간으로 나눈다.
- `TripView`가 문서를 만들자마자 둔 복사본을 넣고(`applyPendingCopy`), 서버가 받았으면(`synced`이고 `hasUnsent()`가 거짓) 지운다. `localLoaded`로는 지우지 않는다. 여행을 지우면 키도 지운다.
- 견본 여행에는 만든 사람 도구(`OwnerTools`)가 없어서 복사 단추가 없다.

## 공유받기 (`src/share/`)

자세한 이유는 결정 0039와 0083에 있다.

- `public/manifest.webmanifest`의 `share_target`은 `POST /share`다(`multipart/form-data`, 사진은 `photos`). 서비스 워커(`sw/sw.js`의 `receiveShare`)가 받아 다시 연다. 아이콘은 `public/icons/`에 있다.
  - 사진이 없으면 `/share?title=...&text=...&url=...`로 연다. 아래 링크 공유 흐름(`ShareFlow`)이다.
  - 사진이 있으면 위치를 읽는 데 드는 조각만 Cache Storage `tripcanvas-share`에 두고 `/share?photos={id}`로 연다. 이름과 모양은 `share/sharedPhotos.ts`와 `sw/sw.js`가 같아야 한다.
  - 조각은 `share/shareKeep.ts`의 `keptRanges`가 화면과 같은 읽기(`readPhotoBytes`)로 고른다. 빌드 때 `vite.serviceWorker.ts`가 이 파일을 묶어 `dist/sw.js`에 넣는다. 그래서 `shareKeep.ts`와 그것이 가져오는 파일은 React, DOM, 화면 코드를 가져오지 않는다.
  - 화면은 꺼낸 사진을 `readSharedPhotoFile`로 읽는다. 원래 파일의 자리를 조각에서 찾는다.
  - 서비스 워커 없이 Nginx가 받으면 `/share?failed=1`이다. 공유 안내 화면이 다시 공유하라고 알린다.
- 여행 고르기와 토큰 받기는 `useShareTrip.ts`, 그 조각은 `ShareTripParts.tsx`다. 링크와 사진 흐름이 같이 쓴다.
- 사진 흐름(`SharePhotosFlow`)은 `takeSharedPhotos`로 조각을 한 번 꺼내고 바로 지운다. 확인 목록은 `PhotoReviewStep`을 지도 없이(`onAdd`, `onFocusSpot`, `onShowPin` 없이) 쓴다. 넣기와 안내는 `SharePhotosFooter`와 `photoAddState.ts`다. 서버가 받은 뒤에만 줄에 넣었다고 적는다.
- 사진 공유는 개발 서버에서 볼 수 없다. `npm run build` 뒤 `npm run preview`로 열고, 폼으로 `POST /share`에 사진을 보내 본다.
- 공유 글은 `sharedText.ts`의 `readSharedContent`로만 읽는다. 믿을 수 없는 입력이다. 링크는 `isWebUrl`을 지난 것만 쓰고, 누를 수 없게 글로만 그린다.
- 고를 여행은 `shareTrips.ts`의 `loadShareTrips`가 모은다. 하나뿐이면 바로 고르고, 여럿이면 사람이 고른다. 내가 만든 여행에 토큰이 없으면 고를 때 받는다(`issueShareToken`). 이미 있는 쓸 수 있는 토큰은 덮지 않는다.
- 확인 단계는 붙여넣기의 `pasteReview.ts`를 그대로 쓴다(`shareReview.ts`). 여행을 바꿔도 링크를 다시 읽지 않는다.
- 누를 수 있는지와 넣은 뒤의 안내는 `addState.ts`가 정한다. `synced`일 때만 쓴다. 넣은 뒤에는 이 연결의 문서에 핀이 있고 `connection.hasUnsent()`가 `false`가 될 때까지 "넣었어요"라고 하지 않는다.
- 넣은 핀이 문서에 없으면 `collab/deletedPins.ts`의 `hasDeleteRecord`로 남이 지운 것인지 본다. 지웠으면 넣은 것이다. 아니면 `localLoaded`이고 보낼 것이 없을 때만 다시 누르게 한다. 사진의 `photoAddState.ts`도 같다.
- 다시 연결하면 `hasUnsent()`가 잠깐 `true`로 돌아간다. 서버가 받은 것을 한 번 보면 `delivered`로 남긴다. 넣은 결과와 `delivered`는 `ShareFlow`가 든다. 토큰을 새로 받으면 `ShareFooter`가 새로 만들어진다.
- `hasUnsent()`를 믿으려면 `useTripConnection`의 `waitForLocal`을 켠다. 기기 저장본을 다 읽은 뒤에 연결한다. 여행 화면은 켜지 않는다.
- `connection.hasUnsent()`와 `subscribeUnsent`는 `TrackedConnection`에 있다. 테스트는 `fakeConnection.setUnsent`로 바꾸고, `lastDoc()`으로 쓴 문서를 본다.
- 고른 여행의 지역에서 가까운 장소를 먼저 찾는다(결정 0040). 여행을 바꿔 지역이 달라지면 다시 찾는다. 사람이 고른 장소와 하나뿐인 결과는 지킨다.
- 개발 서버로 볼 때는 `/share?text=https://...`를 직접 연다. 실제 공유 목록은 HTTPS로 연 사이트를 안드로이드에 설치해야 뜬다.

## 약관, 개인정보 처리방침, 도움말 (`src/legal/`, `src/help/`)

자세한 이유와 처리방침의 근거 표는 결정 0090에 있다.

- 세 페이지는 서버를 부르지 않는다. 로그인 없이 연다.
- **저장하는 값, 보관 기간, 이 기기에 두는 것, 바깥 서비스가 바뀌면 `PrivacyPage.tsx`도 같이 고치고 `siteInfo.ts`의 시행일을 바꾼다.** 결정 0090의 근거 표에 줄을 더한다.
- 도움말은 `docs/product.md`에 있는 기능만 적는다. 답의 단추 이름은 화면 글 그대로 `` `추가` ``처럼 감싼다. 화면 글을 바꾸면 `helpTopics.ts`도 고친다.
- 지도가 없는 화면의 아래에는 `components/SiteFooter.tsx`의 `SiteFooter`를 둔다. 카카오 로그인 단추 아래에는 `LoginConsentNote`, 입장 단추 아래에는 `ConsentNote`를 둔다.
- **이용약관과 처리방침의 판은 시행일이다(결정 0093).** `siteInfo.ts`의 `TERMS_VERSION`, `PRIVACY_VERSION`에서 페이지의 시행일 글을 만든다. 바꾸면 API 서버의 `account/LegalVersions.java`도 같이 바꾼다. `legal/legalVersions.test.ts`가 견준다.
  - 판을 바꾸면 카카오로 로그인한 사람 모두가 다음에 다시 동의한다. 다시 묻지 않을 고침이면 시행일을 바꾸지 않는다.
- 세 페이지는 처음 열 때 받는 조각이다(결정 0110). 서비스 워커가 빌드 결과를 모두 받아 두므로 받아 둘 파일에 따로 더하지 않는다.

## 오프라인 보기 (`src/offline/`, `sw/`)

자세한 이유는 결정 0077에 있다.

- 서비스 워커는 빌드한 화면에서만 켠다(`offline/serviceWorker.ts`). 개발 서버에는 `/sw.js`가 없고, 같은 주소에 남은 것은 지운다. HMR을 가리지 않는다.
- 원본은 `sw/sw.js`다. 빌드 때 `vite.serviceWorker.ts`가 이번 빌드의 파일 목록과 지문, 묶은 `share/shareKeep.ts`를 채워 `dist/sw.js`로 낸다. 확인은 `npm run build` 뒤 `npm run preview`로 한다.
- 서비스 워커는 댓글 알림의 푸시도 받는다(위 '댓글 알림').
- 서비스 워커가 받아 두는 것은 우리 파일과 Google Fonts, 공유받은 사진의 위치 조각(결정 0083)뿐이다. `/api/`, `/oauth2/`, `/login/oauth2/`, `/realtime`과 카카오 주소는 손대지 않는다(결정 0007). 새 바깥 주소를 받아 둘 일이 생기면 `infra/nginx/nginx-start.sh`의 `connect-src`에도 더한다.
- 화면 주소는 서버에 먼저 묻고, 닿지 못하면 받아 둔 `index.html`을 준다. `skipWaiting`을 부르지 않는다.
- 여행 정보는 `offline/savedTrips.ts`가 `tripcanvas.saved.{여행 id}`에 둔다. `TripView`가 서버에서 받을 때마다 쓴다.
- 서버에 닿지 못하면(`status` 0) 저장본으로 연다. `TripMapScreen`의 `offline`이 참이다. 서버가 답한 실패는 지금처럼 알린다.
- 토큰이 만료됐어도 서버에 닿지 못하면 `resolveTripAccess`가 `readStoredToken`으로 이 기기의 토큰을 쓴다.
- `offline`이면 `connectionNotice`가 처음 연결하는 중에도 띠를 띄운다. 장소 검색, 붙여넣기, 장소 넣기, 설정을 감춘다(`canSearch`). 문서 쓰기는 막지 않는다.
- 지도를 받지 못하면 `MapCanvas`의 `다시 시도` 대신 상태 띠 아래에 "지도를 띄우지 못했어요"를 쌓고(`failedNote`가 null), 툴바의 지도 찍기 안내를 감추고, 휴대폰 시트를 펼친다. 인터넷이 돌아오면 못 찾은 카카오 핀을 다시 찾는다.
- 첫 화면은 서버에 닿지 못하면 토큰이 있는 저장본(`listOpenableSavedTrips`)을 `SavedTrips`로 보여 준다.
- 로그아웃, 여행 지우기, 여행에서 나가기, 탈퇴는 `forgetTripOnDevice`로 저장본, 여행 문서와 핀 페이지의 IndexedDB를 지운다. 로그아웃은 `forgetOwnTripsOnLogout`으로 내가 만든 여행의 토큰과 저장본만 지운다. 이 기기에 여행 내용을 새로 두면 여기서도 지운다.
- E2E와 성능 재기는 서비스 워커를 막는다(`serviceWorkers: "block"`).
- 직접 볼 때는 `npm run preview`로 연 뒤 브라우저의 오프라인 흉내를 켜고 연 적 있는 여행을 다시 연다.

## 댓글 알림 (`src/push/`)

자세한 이유는 결정 0092에 있다. API는 `docs/architecture.md`의 '2단계: 댓글 알림'에 있다.

- 받는 사람은 `collab/commentPush.ts`의 `commentPushRequest`가 문서에서 계산한다. 부른 사람(`mentions`)과, 장소를 넣은 사람·그 장소에 댓글을 쓴 사람(`followers`)이다. 나는 뺀다. 부른 사람도 `followers`에 들 수 있다. 무엇을 보낼지는 서버가 이 기기의 설정을 보고 정한다. 참여자 id의 꼴은 거르지 않는다. 서버가 틀린 값을 버린다.
- `TripMapScreen`은 댓글 id를 먼저 짓고 `addComment`에 `newId`로 넘긴다. `added`이고 `synced`일 때만 `services.push.notify`를 부른다. 실패해도 다시 하지 않는다.
- 장소 이름은 `pushPlaceName`이다. 사람이 쓴 이름, 검색어, 자리 제목만 쓴다. `pinLabel`을 쓰지 않는다(결정 0007).
- `TripServices.push`가 `null`이면(견본) `이 기기 알림`을 그리지 않고 부탁하지 않는다.
- 켜고 끄기는 `pushDevice.ts`다. 브라우저(`PushBrowser`)와 API(`PushServerApi`)를 바꿔 끼운다.
  - **권한은 `알림 받기`를 누른 그 자리에서 묻는다.** `changePush`의 첫 기다림이 `requestPermission`이다. 그 앞에 `await`을 넣지 않는다. 사파리가 묻지 않는다.
  - 브라우저의 구독은 사이트에 하나다. 여러 여행이 같이 쓴다. 한 여행에서 끌 때 `unsubscribe`하지 않고 서버의 그 여행 줄만 지운다. 서버 키가 바뀌었을 때만 끊고 새로 받는다.
  - 이 기기에서 켠 것은 `tripcanvas.push.{여행 id}`에 두 종류의 켜고 끔만 적는다. 여행을 열면 `resyncPush`가 서버에 다시 적는다. 권한이 없어졌으면 키를 지운다.
  - `forgetJoinedTrip`이 키를 지운다. 로그아웃은 `forgetOwnTripsOnLogout`이 토큰을 지우기 전에 `turnOffPushOnLogout`을 부른다.
- 화면은 새 소식 패널 맨 아래의 `PushSettings`(`tripMap/PushSettings.tsx`)다. 상태는 `usePushSetting`이다. 받을 수 있는지는 `pushSupport`가 정한다. 아이폰·아이패드 브라우저 탭은 `ios-browser`로 홈 화면에 추가하라고 알린다. 개발 서버는 `dev`다.
- 서비스 워커는 `sw/sw.js`의 `push`와 `notificationclick`이다. 받은 값 읽기, 같은 장소의 알림 합치기, 창 고르기, 주소 짓기는 `push/pushNotice.ts`에 두고 시험한다. 빌드 때 `vite.serviceWorker.ts`가 이 파일을 묶어 넣는다. 그래서 이 파일은 React, DOM, 화면 코드를 가져오지 않는다.
  - 알림의 `tag`는 `{여행 id}:{핀 id}`다. 합친 수는 알림의 `data`에 둔다.
  - 그 여행 화면이 보이고 초점이 있으면 띄우지 않는다. 구독이 애플 푸시면 늘 띄운다(`isApplePush`).
  - 어느 화면인지는 `client.url`을 믿지 않는다. 화면 안에서 옮긴 주소가 들지 않는다. 보이고 초점이 있는 창에 `tripcanvas:where`를 보내 묻고(`currentUrl`), `PushOpenListener`가 받은 포트로 `location.href`를 돌려준다. 0.5초 안에 답이 없으면 `client.url`이다.
  - 누르면 여는 주소는 `noticeUrl`이 id로 짓는다. 알림이나 푸시에 든 주소를 열지 않는다.
  - 열린 창이 있으면 앞으로 가져와 `tripcanvas:open-pin` 메시지를 보낸다. `App`의 `PushOpenListener`가 받아 `/trips/{여행 id}?pin={핀 id}`로 옮긴다. 없으면 새 창을 연다.
- `TripView`는 `?pin=`을 `openPinId`로 넘긴다. `TripMapScreen`은 서버와 한 번 맞춘 뒤(`everSynced`) 그 핀이 있으면 카드를 열고 `onOpenPinDone`으로 주소에서 지운다. 핀이 없으면 지금 `synced`일 때만 지운 장소로 보고 주소를 지운다. 끊긴 동안이면 다시 맞출 때까지 기다린다.
- 개발 서버에는 서비스 워커가 없어 켤 수 없다. `npm run build` 뒤 `npm run preview`로 연다. 미리 보기 서버도 `/api`를 API 서버로 넘긴다. API 서버에 VAPID 키가 있어야 한다(`api/CLAUDE.md`). Chrome은 localhost에서 푸시를 받는다.

## 견본 여행 (`src/demo/`)

자세한 이유는 결정 0068에 있다.

- `/demo`는 `TripMapScreen`을 그대로 쓴다. 문서와 접속 상태는 `openDemo.ts`가 브라우저 메모리에 만든다.
- **여행 지도 화면이 API나 이 기기의 저장소를 새로 쓰면 `tripMap/tripServices.ts`의 `TripServices`에 넣는다.** 화면에서 `api/endpoints.ts`의 함수를 바로 부르지 않는다. 견본에서 할 일은 `demo/demoServices.ts`에 적는다. 할 수 없는 일이면 `null`로 두고 화면이 단추를 감추거나 알린다.
- `DemoPage.test.tsx`가 바깥 요청, WebSocket, IndexedDB, localStorage 쓰기가 하나도 없는지 지킨다. `카카오로 시작하기`의 담기만 따로 시험한다. 새 패널을 만들면 여기서도 한 번 연다.
- 장소는 널리 알려진 공공 장소만 쓴다. 숙소, 식당, 사람은 지어낸다. 카카오에서 받은 값을 옮겨 적지 않는다.
- 화면 높이를 `100dvh`로 재면 견본에서는 위의 띠만큼 넘친다. `demo.css`가 시트의 높이를 덮어쓴다.
- 띠의 `내 여행으로 만들기`가 `DemoImportDialog`를 연다([결정 0102](../docs/decisions/0102-demo-trip-import-after-login.md)). `카카오로 시작하기`를 누를 때만 `demo/demoImport.ts`의 `saveDemoImport`가 견본 문서, 제목·기간·지역, 나의 id, 이름, 견본 검색 장소를 localStorage `tripcanvas.demoImport`에 담는다. 견본이 이 기기에 쓰는 것은 이것 하나다.
  - 첫 화면(`HomePage`)은 로그인한 사람에게 담은 것이 있으면(`demoImportStore.ts`의 `hasDemoImport`) 동의 뒤에 환영 화면이나 내 여행 목록 대신 `DemoImportStep`을 보인다. 로그인 전이면 담아 뒀다고 알린다.
  - `importDemo`가 새 여행을 만들고 `collab/demoImport.ts`의 `buildDemoImport`로 바이트를 한 번 지어 여행 복사의 자리(`savePendingCopy`)에 둔다. 넣고 지우는 것은 여행 복사와 같다.
  - 담은 것은 여행을 만들 때, `만들지 않기`, 약관 거절, 하루가 지났을 때 지운다(`readDemoImport`가 읽으며 지운다).
  - 견본 검색 장소의 id와 좌표는 `demoServices.ts`의 `demoSearchPlaces`다. 견본 장소를 바꾸면 담기와 옮기기도 그 값을 쓴다.

## 핀 페이지 (`src/pinPage/`)

- 핀 카드의 `페이지 열기`로 오른쪽 패널에 연다. `카드로`는 핀 카드로 돌아간다. 페이지 코드는 `PinPageLoader`가 `lazy`로 열 때 불러온다. 받지 못하거나 그리다 멈추면 패널 안에만 안내와 `다시 시도`를 보인다. 여행 화면은 남는다.
- BlockNote 패키지(`@blocknote/*`, `@mantine/*`, `y-prosemirror`)는 정확한 버전으로 고정한다. 올리면 `pageCollab.test.ts`를 꼭 돌린다.
- 스키마는 `pageSchema.ts`다. 기본 블록에서 파일·영상·소리 블록을 뺐다. 사진(`image`) 블록은 있다.
- 편집기는 서버와 맞춘 뒤에 띄운다. 기기 저장본에 씨앗 말고 내용이 있으면(`pageHasContent`) 끊긴 채로도 띄운다. 한 번 띄우면 연결이 끊겨도 내리지 않는다.
- 편집기 설정은 `pageEditorOptions.ts` 하나다. 화면과 테스트가 같이 쓴다. ProseMirror history를 끄고 y-prosemirror 되돌리기만 쓴다.
- 페이지 패널 안의 되돌리기 단축키는 창으로 올려 보내지 않는다. 여행 문서를 되돌리지 않게 한다.
- `participant`는 연결하자마자 보낸다. 참여자 목록이 늦게 오면 커서 이름표를 `updateUser`로 고친다.
- 보기 권한이면 편집기를 읽기 전용(`editable={false}`)으로 띄운다.
- 사진은 `photos/photoFiles.ts`의 `createPhotoFiles(여행 id, 토큰, 알림)`이 BlockNote `uploadFile`·`resolveFileUrl`을 맡는다([결정 0034](../docs/decisions/0034-photo-upload-through-api-rustfs.md)).
  - 올리기는 `resizePhoto`로 긴 변 2000px JPEG를 다시 만들어 `uploadPhoto`로 보낸다. 다시 만들면 EXIF(찍은 위치)가 빠진다. 블록에는 서버가 돌려준 `url`만 쓴다.
  - 보기는 이 여행의 사진 주소(`isTripPhotoUrl`)면 `fetchPhoto`로 토큰을 실어 받고 blob 주소로 바꾼다. 같은 주소는 한 번만 받는다. 페이지를 닫으면 blob 주소를 놓는다(`dispose`).
  - 바깥 http(s) 사진은 그대로 그린다. 다른 여행의 사진 주소와 그 밖의 주소는 그리지 않는다.
  - 붙여 넣거나 끌어다 놓은 글의 `data:` 사진은 문서에 넣지 않는다(`dataPhotos.ts`). 글은 넣고 사진만 빼고 알린다. 문서가 커져 실시간 서버의 크기 제한에 걸리기 때문이다. 남이 보낸 변경과 되돌리기는 막지 않는다. 이미 문서에 든 사진은 편집기 안에서 옮길 수 있다.
  - 사진을 고르기 전 블록은 빈 주소로 묻는다. 빈 주소는 그대로 돌려준다. 거절하면 콘솔에 오류가 남는다.
  - 보기 권한이면 `uploadFile`을 넘기지 않는다. 사진 패널에 올리기 탭이 없다.
  - 올리기가 실패하면 페이지 위에 `errorMessage(오류, "photo")` 글을 띄운다. BlockNote 패널의 짧은 오류와 같이 나온다.
  - jsdom에는 canvas가 없다. 줄이는 크기 계산(`fitLongSide`)과 올리기·보기 흐름(`createPhotoFiles`의 `deps`)을 따로 시험한다.
- 빈 페이지면 편집기 아래에 틀 고르기(`PageTemplatePicker`)를 보인다(결정 0055).
  - 틀의 내용과 순서는 `pageTemplates.ts`에 있다. 글을 바꾸면 `docs/product.md`의 표도 고친다. 카카오에서 찾은 값은 넣지 않는다.
  - 비었는지는 편집기가 아니라 문서로 본다(`collab/pinPage.ts`의 `pageIsBlank`). 글이 있는 페이지를 열 때 단추가 잠깐 보이지 않게 한다.
  - `insertPageTemplate`은 첫 줄 **위에** 끼워 넣는다. 첫 줄을 `updateBlock`이나 `replaceBlocks`로 바꾸지 않는다. 남이 그 줄에 쓰던 글이 사라진다.
  - 넣은 뒤 `collab/pageUndo.ts`의 `protectLastStep`을 부른다. 그 단계를 되돌릴 때만 남이 글을 쓴 블록을 남기고, 블록이 하나는 남게 한다. 다른 되돌리기는 거르지 않는다.
  - 편집 권한이고 `synced`일 때만 보인다.
  - 저장한 틀(결정 0101)도 같은 단추 줄에 둔다. 순서는 `templateChoices`가 정한다. `PinPage`의 `tripDoc`이 없으면 정해진 틀만 보인다.
  - 글이 있는 페이지에는 `틀로 저장`을 둔다. `SaveTemplateDialog`가 이름을 받아 저장하고, 저장한 틀을 지운다. 빈 페이지에서는 저장한 틀이 있으면 `틀 정리`로 같은 대화상자를 연다. 대화상자는 페이지 패널 밖(`document.body`)에 그린다.
  - 페이지를 틀로 바꾸는 것은 `templateFromPage`, 저장한 틀을 넣을 블록으로 거르는 것은 `templateBlocksToInsert`다(`templateBlocks.ts`). 문서의 틀은 다른 기기가 쓴 값이라 넣기 전에 꼭 거른다.
- 머리에 이름, 주소, 전화(`tel:`), 카카오맵 링크를 보여 준다(`pageFacts.ts`). 카카오 핀은 다시 찾은 값, 직접 핀은 위치로 찾은 주소를 쓴다. 페이지 문서에 쓰지 않는다(결정 0007).
- 페이지 문서의 접속 상태로 `participant`를 보낸다. BlockNote가 `user`(이름표)와 `cursor`를 보낸다.
  - 머리에 페이지를 연 사람을 참여자 id로 묶어 보여 준다(`presence/pageEditors.ts`). `cursor`가 있으면 "편집 중", 없으면 "보는 중"이다.
  - 남의 글 커서는 `renderPageCursor`로 그린다. 이름은 글로만 넣고, 색은 `#RRGGBB`만 쓴다.
- 열어 둔 페이지는 핀이 사라지면 닫는다. 핀을 지워도 페이지 문서는 남고, 되돌리면 다시 열 수 있다(결정 0029).
- 페이지 패널 클래스는 `pin-page-panel`이다. 전역 `.page`와 겹치지 않게 한다.

## 번들 크기 (결정 0110)

첫 화면과 가벼운 화면이 받는 자바스크립트를 작게 둔다. 전후 숫자와 이유는 [결정 0110](../docs/decisions/0110-route-chunks-and-light-first-screen.md)에 있다.

- **큰 라이브러리와 일부 화면에서만 쓰는 코드는 `import()`로 처음 쓸 때 받는다.** 지금 나눈 곳은 이렇다.
  - 경로: `/`(첫 화면)와 없는 페이지만 앱 묶음에 둔다. 나머지 경로는 `lazyPages.tsx`가 처음 열 때 받는다. 새 경로를 만들면 여기에 경로 이름 차례로 더하고 `App.tsx`는 같은 이름을 가져온다.
  - 핀 페이지(BlockNote)는 `PinPageLoader`, 해외 지도(MapLibre)는 `map/loadWorldMap.ts`와 `loadWorldRecapMap.ts`가 받는다.
  - 내 여행 목록의 복사 창은 `tripCopy/LazyListCopyDialog.tsx`가 누를 때 받는다. 실시간 연결과 Yjs를 첫 화면에 싣지 않는다.
  - 견본 가져오기 화면은 `pages/LazyDemoImportStep.tsx`가 처음 보일 때 받는다. 첫 화면은 담은 것이 있는지만 `demo/demoImportStore.ts`로 본다(결정 0102).
- **첫 화면 묶음(`main.tsx`에서 정적으로 닿는 코드)에는 Yjs, 실시간 연결, MapLibre, BlockNote를 넣지 않는다.** 여행 화면 묶음에는 MapLibre와 BlockNote를 넣지 않는다. `bundleBoundaries.test.ts`가 지키고, 실패하면 그 라이브러리까지 가는 import 길을 보여 준다.
  - 첫 화면과 `offline/forgetJoinedTrip.ts`(로그아웃, 동의 거절, 탈퇴가 부른다)는 Yjs를 쓰는 파일을 가져오지 않는다. 이 기기 저장의 키와 IndexedDB 이름은 가벼운 파일에 둔다(`tripCopy/pendingCopyKey.ts`, `tripMap/commentsSeenKey.ts`, `realtime/databaseNames.ts`, `demo/demoImportStore.ts`, `tripCopy/bytesText.ts`). 새 키도 그렇게 둔다.
- **화면 CSS는 나누지 않는다.** 경로를 나누면 CSS도 따라 나뉜다. 그러면 처음 여는 화면의 CSS가 `index.css` 뒤에 붙어 공용 클래스의 값이 바뀌고(`.card`의 간격), 다른 화면 CSS의 클래스가 빠진다(공유받기가 쓰는 `tripMap.css`의 `.btn.small`).
  - 그래서 `vite.screenStyles.ts`가 `src/`의 CSS를 `screens` 파일 하나로 묶어 `base`(`index.css`) 앞에 건다. 차례가 바뀌면 빌드가 멈춘다.
  - `src/`는 그 파일 옆의 폴더로 찾는다. 폴더 이름(`web`)에 기대지 않는다. 운영 이미지는 `/src`에서 빌드한다. 묶는 규칙을 고치면 `docker build web`으로도 빌드해 본다.
  - 열 때 받을 CSS는 같은 파일의 `LAZY_CSS`에 더한다. 지금은 `pinPage/`뿐이다. MapLibre CSS는 `src/` 밖이라 저절로 열 때 받는다.
  - 개발 서버는 시작할 때 화면 코드를 차례로 모두 받고 `index.css`를 맨 뒤로 옮긴다(`devStyleOrder.ts`). 빌드와 같은 모양을 본다.
- 새로 나누는 컴포넌트는 `components/lazyChunk.ts`의 `LazyChunk`(모듈에 하나)와 `components/ChunkLoader.tsx`로 그린다. `React.lazy`를 바로 쓰지 않는다. 핀 페이지의 `PinPageLoader`는 그 전에 만든 것이다.
  - 받는 동안(`loading`)과 받지 못했을 때(`failed`)를 그 자리에 그린다. 경로는 머리줄과 "화면을 불러오는 중이에요."(`Loading`), 실패하면 경고 알림과 `다시 시도`다. 새로 배포한 뒤 옛 화면에서 옮길 때도 받지 못한다.
  - 그리다 난 다른 오류는 잡지 않고 올려 보낸다(`ChunkLoadError`만 잡는다).
  - 이미 받은 조각은 기다리지 않고 바로 그린다.
- 화면 시험은 `test/setup.ts`가 테스트 파일이 만든 조각을 모두 미리 받는다(`preloadChunks`). 그래서 지연 로드 전처럼 바로 그린다. 받는 동안과 실패는 `components/ChunkLoader.test.tsx`가 본다.
- 서비스 워커는 빌드 결과를 모두 받아 둔다(결정 0077). 나눈 조각은 저절로 목록에 들어서 오프라인에서도 열린다. 대신 쓰지 않는 파일을 빌드 결과에 내지 않는다.
  - BlockNote가 내는 이모지 이름 파일은 한국어와 영어만 남긴다(`vite.emojiLocales.ts`). BlockNote를 올려 이모지 이름 표의 모양이 바뀌면 빌드가 멈춘다. 그때 이 파일을 고친다.
- 크기는 `npm run build`가 적는 청크 크기로 본다. 큰 의존성을 더하면 첫 화면(`index-*.js`)이 커지지 않았는지 본다. 화면 CSS(`screens-*.css`)는 모든 경로가 받는다.

## 휴대폰 화면 (F-10)

자세한 이유는 결정 0035에 있다. 시안은 아티팩트 「트립캔버스 화면 시안」의 `M01` ~ `M12`다(`docs/mockups/design-rules.md`의 화면 목록).

- 767px 이하가 휴대폰이다. CSS는 `@media (max-width: 767px)`, 코드는 `tripMap/mobileSheet.ts`의 `MOBILE_QUERY`다. 둘을 같이 고친다.
- 배치는 CSS가 한다(`tripMap.css`, `lodging.css`, `index.css`의 휴대폰 구역). 화면 코드는 넓은 화면과 같다. `useIsMobile`로 휴대폰에서만 다른 동작만 고른다.
- 상태와 계산은 `mobileSheet.ts`의 순수 함수다. 시트 높이와 끌기(`sheetHeights`, `dragSheetHeight`, `snapSheet`), 떠 있는 것(`mobileLayer`), 그날 요약(`daySummary`), 툴바 안내(`toolbarHint`).
- 휴대폰에서만 그리는 조각은 `MobileChrome.tsx`에 있다. 머리줄, 시트 손잡이, `+`, 화면 머리줄이다. 시트 끌기는 `useSheetDrag`다.
- 넓은 화면의 왼쪽 카드(`.trip-card`)가 아래 시트다. `data-sheet`가 `collapsed`나 `expanded`다. 시트 높이는 `--sheet-h`이고 끄는 동안은 `.trip-screen`의 인라인 스타일로 넣는다. 펼친 높이는 CSS와 `sheetHeights`가 같은 식으로 센다. 상태 띠의 아래 끝은 `--status-bottom`이다. 하나를 고치면 같이 고친다.
- `.trip-screen`의 `data-layer`가 지금 떠 있는 것이다(`sheet`, `card`, `screen`, `placing`, `peek`). 가려진 것은 CSS로 숨기기만 한다. 언마운트하지 않아 초안과 상태가 남는다.
- 붙여넣기 줄과 사진으로 찾은 줄의 `지도`는 `viewPasteSpot`이다(결정 0086). 휴대폰은 패널 상태에 `peek`을 켜 `peek` 층으로 바꾸고, 툴바에 `붙여넣기로 돌아가기`만 남긴다. 비울 자리는 `mobilePinPadding("peek", …)`이다. 여럿 가운데 고르기(`onFocusPlace`)는 패널을 가리지 않는다.
- 오른쪽 패널(`.trip-panel`)은 아래 카드, 넓은 패널(`.wide`, `.lodging-wide`, `.pin-page-panel`, `.screen`)은 화면 가득이다. 새 패널을 만들면 이 둘 중 하나에 넣는다.
- 휴대폰에서는 동선 끌기 손잡이를 그리지 않는다. 동선은 보기만 한다.
- 화면 가득 여는 패널은 지도 위 상태 띠를 덮는다. 패널 첫머리에 `PanelStatus`를 둬 끊김과 보기 전용을 알린다. 이 띠가 있으면 지도 위 띠(`.trip-status`)는 숨긴다. 핀 페이지는 끊김을 스스로 알리므로 보기 전용만 둔다.
- 휴대폰의 툴바 안내(`toolbarHint`)는 툴바가 아니라 `TripStatus` 안에 끊김 띠와 쌓아 보여 준다.
- 화면 밖에 있는 남의 커서 이름표는 `mobileEdgeInsets`로 머리줄과 아래에 뜬 것을 피해 붙인다. 이름표는 누를 수 있어 겹치면 단추를 가로챈다. 지도 위 띠가 있으면 그 아래에 둔다(`TripStatus`의 `onBottom`). 둘 높이가 없으면 `null`을 돌려주고 이름표를 감춘다.
- 넓은 화면은 `EDGE_INSETS`를 쓴다. 아래는 툴바 위에 붙인다. 툴바 높이를 바꾸면 같이 고친다.
- 휴대폰 검색을 고르지 않고 닫으면(`closeSearch`) 미리보기를 지운다. 결과를 골라 닫으면 남긴다.
- 핀으로 옮길 때는 `mobilePinPadding`으로 덮인 만큼 비운다. 지도의 핀을 누르면 `isPinClear`가 거짓일 때만 지도를 옮기고, 남을 따라가는 중이면 옮기지 않는다. 길게 눌러 만든 핀은 `useFollow`의 `afterRelease`로 손을 뗀 뒤에 본다.
- 처음 지도를 맞출 때는 `sheetFitPadding`으로 시트가 덮는 만큼 아래를 비운다. 펼친 시트(오늘 모드)도 셈에 넣는다.
- 휴대폰 화면 테스트는 `TripMapScreen.mobile.test.tsx`다. `matchMedia`를 바꿔 끼운다. jsdom은 CSS를 모르니 숨긴 요소도 DOM에 있다.
- 실제 배치는 브라우저 도구의 `resize_window`(mobile 프리셋)로 본다.

## 구간 이동 시간 (결정 0050, 0104)

Day 탭의 동선(데스크톱 카드와 휴대폰 시트)과 오늘 모드의 다음 장소에 나온다. 보드와 숙소 비교표는 직선 거리 그대로다. 카카오 값과 사람이 적은 값 두 가지가 있다.

- **사람이 눌렀을 때만 부른다.** 하루 몫을 서비스 전체가 나눠 쓴다. `request`는 누르는 자리에서만 부르고 이펙트에서 부르지 않는다. 화면 테스트가 요청 수를 센다.
- 값은 `travelTimeStore.ts`의 메모리에만 둔다. 문서, 접속 상태, localStorage, IndexedDB에 쓰지 않는다(결정 0007). 여행 화면마다 하나다.
- 값의 열쇠는 종류와 두 자리의 좌표다. 핀 id가 아니다. 순서를 바꾸거나 직접 핀을 옮기면 바뀐 구간만 모르는 구간이 된다.
- 한 번에 3개까지 부른다. Day를 바꾸거나 순서가 바뀌어 사라진 구간은 `useTravelTimes`가 줄에서 뺀다.
- 429는 둘이다. `ROUTE_QUOTA_EXCEEDED`면 그 종류만 멈추고 안내한다. `TOO_MANY_REQUESTS`면 줄을 모두 비운다. 다른 실패는 그 구간에 `다시`를 둔다.
- 구간은 `routeViews.ts`의 `planSegments`가 만든다. 이웃한 두 핀마다 `PlanLeg`(`fromId`, `toId`, `points`) 하나다. 위치를 모르는 핀의 앞뒤는 `points`가 null이라 카카오에 묻지 않는다. `planLegs`와 다르게 건너뛰어 잇지 않는다. 그런 구간을 사람이 적지 않았으면 하루 합도 없다.
- 걷기가 2시간을 넘으면 "경로 없음"이다. 좌표가 같은 두 자리는 부르지 않고 0분으로 센다.
- 그리는 것은 `DayTravel.tsx`다. 저장소를 여기서 구독한다. `TripMapScreen`에서 구독하면 값이 올 때마다 지도 화면 전체를 다시 그린다.
- 사람이 적은 값(결정 0104)은 문서의 `legTimes`다. `TripMapScreen`이 `createLegTimesStore`로 구독해 넘긴다. 값이 드물게 바뀌어서다.
  - 어느 값을 쓸지는 `legTimeViews.ts`의 `resolveLegTime`이 정한다. 적은 값, 이 기기의 카카오 값 차례다. 카카오에 물을 구간은 `kakaoLegs`로 고른다. 적은 구간은 묻지 않는다.
  - 적기 칸은 `LegTimeEdit.tsx`다. 줄 사이(`DayRoute`의 `GapRow`)와 다음 장소(`NextTravel`)에 둔다. `key`는 `legTimeKey`다. 순서가 바뀌어 다른 구간이 되면 초안을 버린다.
  - 시간 글은 `parseStay`로 읽는다. 머무는 시간과 같은 꼴이다.
  - 저장할 때 칸을 연 때의 값과 견준다. 바꾸지 않았으면 쓰지 않고 닫는다. 연 사이 남이 고친 값을 덮거나 지우지 않는다.
  - 남이 같은 구간을 적어 카카오 부분이 생기거나 없어져도 칸이 새로 만들어지지 않게 둔다. `GapRow`는 조각의 `key`로, `NextTravel`은 칸을 늘 마지막 자리에 두어 지킨다.
  - 하루 합은 카카오 값이 섞일 때만 "약"을 붙이고 카카오 출처를 적는다.

## 하루 시간표 (결정 0058, 0061, 0063)

- 문서에 쓰는 것은 `collab/schedule.ts`의 `setPinStay`(핀의 `stayMinutes`), `setPinArriveAt`(핀의 `arriveAt`), `setDayStart`(`dayStarts` 맵) 셋이다. 도착과 출발 시각은 쓰지 않는다.
- 계산과 글은 `trip/schedule.ts`가 한다. 모르는 시간은 빼고 더하고 그 뒤에 "빨라도"를 붙인다. 직선 거리로 어림하지 않는다.
- `buildSchedule`의 시각은 그 Day의 자정부터 센 분이다. 시각을 모르는 앞부분은 null이다. 방문 시각을 만나면 거기서부터 다시 세고, 늦으면 늦은 시각으로 이어 센다.
- `tripMap/scheduleViews.ts`가 동선과 이동 시간을 계산에 잇는다. 이동 시간은 `resolveLegTime`으로 읽기만 한다. 사람이 적은 값이 먼저다(결정 0104). 여기서 `request`를 부르지 않는다.
- 이동 시간 저장소를 시간표 때문에 구독할 때 `useTravelTimes`를 쓰지 않는다. 그 훅은 자기 구간에 없는 기다리는 줄을 뺀다.
- 시작 시각과 방문 시각 칸(`TimeField.tsx`)은 Enter를 누르거나 칸을 벗어나면 한 번 쓴다. 손가락으로 고르는 기기(`pointer: coarse`)만 1초 동안 더 고치지 않아도 쓴다. 키보드로 칠 때 타이머를 쓰면 시만 고친 중간 값이 저장된다.
- 날짜, 방문 시각, 머무는 시간은 핀 카드의 `PlanSection.tsx`가 세 칸에 지금 값을 보여 준다(결정 0072). 확정한 장소와 자리에만 나온다.
  - 칸을 누르면 `DayPicks`, `VisitTimeSection`, `StaySection` 가운데 하나가 열린다. 시험에서 이 칸들을 찾으려면 먼저 `/^방문 시각/` 같은 단추를 누른다.
  - `focusTime`이 바뀌면 방문 시각을 저절로 연다.
- 동선의 시각 칸은 `StopTime.tsx`다. 값은 `scheduleTexts`의 `clocks`가 준다. 앞 줄과 같은 "빨라도"는 null이다. 칸의 글은 낭독기에 숨기고 이름 옆의 숨긴 글(`clock.full`)이 읽힌다.
- 번호를 잇는 선의 자리는 `tripMap.css`의 `--route-axis`다. 시각 칸이나 손잡이의 폭을 바꾸면 같이 고친다.
- 시각 칸을 누르면 패널 상태의 `time`으로 칸에 초점을 준다. 누를 때마다 다른 수라서 카드가 열려 있어도 다시 데려간다.

## 동선 정리 제안 (결정 0066)

- 가장 짧은 순서는 `geo/visitOrder.ts`, 알릴지와 방문 시각 규칙은 `trip/tidyRoute.ts`, 문서 읽기와 쓰기는 `collab/tidy.ts`, 화면은 `tripMap/DayTidy.tsx`다.
- **`reorderDay`는 `basis`(제안의 근거)가 지금 문서와 다르면 `false`이고 아무것도 쓰지 않는다.** 제안에 영향을 주는 값을 새로 만들면 `dayBasis`에도 넣는다.
- 계산을 시간으로 끊지 않는다. 기기마다 제안이 달라진다.
- 카카오에서 받은 좌표는 계산과 지도의 선에만 쓴다. 문서와 접속 상태에 넣지 않는다.
- `collab/undoValues.ts`는 Yjs `UndoManager`의 단계를 고친다. Yjs를 올리면 `undoValues.test.ts`를 먼저 본다.

## 여행지 시간대 (결정 0095)

- 날짜와 시각 계산은 `trip/timeZones.ts`의 순수 함수로만 한다. `Date`의 `getDate`, `getHours`, `toLocale*`로 여행의 날짜를 세지 않는다. 기기 시간대를 따른다.
- 여행의 시간대는 `tripTimeZone(trip)`이다. 국내는 `Asia/Seoul`, 시간대가 하나인 나라는 그 나라의 것이다. 여럿인 나라(`zoneChoices`)는 저장된 `trip.timeZone`이 그 나라의 것이면 그것, 아니면 지역 글로 짐작(`guessZone`)한다.
- 그날의 날짜는 `zonedDate(ms, 시간대)`, 다음 날까지는 `msUntilNextDay`다. 여행 목록의 D-n과 지난 여행은 `tripToday(trip, now)`로 여행마다 센다.
- 캘린더 파일은 `calendarFile(…, 시간대)`가 `zoneChanges`로 `VTIMEZONE`을 짓는다.
- 폼의 `timeZone`은 빈 글이면 고르지 않은 것이다. 나라를 바꾸면 비운다. 화면에 보이는 것은 `values.timeZone || guessZone(나라, 지역)`이다.
- 댓글, 새 소식, 확정한 때처럼 누가 언제 했는지는 기기 시간대 그대로다(`formatMoment`, `newsText.ts`).
- 시험은 시간대를 인자로 넘긴다. 기기 시간대에 기대지 않는다. 시각은 `Date.parse("2027-03-28T01:00:00Z")`처럼 UTC 차이를 붙여 쓴다.

## 오늘 모드 (결정 0049)

휴대폰 시트에서 오늘 갈 곳만 본다. 코드는 `tripMap/today*`, `TodayPanel.tsx`, `useToday.ts`에 있다.

- 오늘은 여행지 시간대의 날짜다(결정 0095). 국내 여행은 서울이다. `TripMapScreen`이 `tripTimeZone(trip)`을 `useToday(now, 시간대)`에 넘기고, `useToday`가 여행지 자정과 `visibilitychange`에 다시 센다.
- 기기와 여행지의 UTC 차이가 다르면 `TodayPanel`의 머리에 `현지 HH:MM` 딱지를 둔다(`localTimeNote`).
- 시각은 `TripMapScreen`의 `now`로 바꿔 끼운다. 렌더마다 같은 함수를 넘긴다.
- 사람이 탭을 고르지 않았으면 고른 탭은 `null`이다. 그때는 오늘 Day를 보여 준다. 여행 기간 밖이면 데스크톱은 전체, 휴대폰은 Day 1이다.
- `오늘`과 `전체 일정`은 화면 상태다(`SheetMode`). `오늘`이면 `TripTabs`가 탭 대신 `TodayPanel`을 그린다. 고른 Day가 오늘이라 지도의 선과 핀도 오늘을 진하게 그린다.
- 다녀왔어요는 `createVisitedStore`가 `tripcanvas.visited.{여행 id}`에 핀 id만 적는다. 문서와 접속 상태에 쓰지 않는다. 여행을 지우거나 여행에서 나가면 키도 지운다.
- 숙소에는 다녀왔어요가 없다. 여러 날에 나오는 핀이라 핀 id로는 날을 나눌 수 없다.
- 네이버 지도에는 `naverSearchLink`로 사람이 쓴 이름이나 검색어만 넘긴다. `pinLabel`을 넘기지 않는다. 카카오에서 찾은 이름이 섞인다(결정 0007).
- `TodaySwitch`는 시트 손잡이 바로 뒤에 두지 않는다. 손잡이 다음 요소는 접은 시트와 오늘 모드에서 숨긴다.

## 테스트

- 순수 함수 테스트는 Node 환경에서 돈다(`vite.config.ts`의 `test.environment`).
- 화면 테스트는 파일 첫 줄에 `// @vitest-environment jsdom`을 쓰고 Testing Library로 띄운다. `afterEach`에서 `cleanup()`을 부른다.
- `src/test/setup.ts`가 모든 테스트 파일보다 먼저 돈다(`vite.config.ts`의 `test.setupFiles`). 화면 테스트에만 건다.
  - `findBy`, `waitFor`, `userEvent`가 끝나면 React Scheduler에 한 차례를 넘긴다. 방금 그린 것의 `useEffect`까지 돈 뒤에 테스트가 나아간다.
  - 테스트마다 문서 제목, `localStorage`, `sessionStorage`, 가짜 시계를 되돌린다.
- 부하가 걸려도 같은 결과가 나오게 쓴다.
  - 비동기로 바뀌는 것(서버 응답 뒤의 이동, 약속 뒤의 알림, 효과가 바꾸는 값)은 `findBy`나 `waitFor`로 기다린다. 처음부터 있는 요소를 `findBy`로 찾으면 글이 바뀌기를 기다리지 않는다.
  - 만든 시각 순으로 보이는 것(핀 등)을 잇따라 만들고 순서를 보면 `now`를 넘겨 시각을 띄운다. 같은 밀리초면 무작위 id 순이다.
  - 정말 오래 걸리는 계산 테스트만 시간 제한을 늘리고, 이유를 주석으로 남긴다.
- API는 `src/test/helpers.ts`의 `fakeFetch`로 흉내 낸다. `"GET /api/me"` 꼴의 키로 응답을 정하고, 정하지 않은 요청은 서버가 꺼진 것처럼 실패한다. 응답 함수가 Promise를 돌려주면 풀릴 때까지 답하지 않는다. 답 순서를 정할 때 쓴다.
- 앱 전체는 `src/test/renderApp.tsx`의 `renderApp(주소)`로 띄운다. 지금 주소는 `data-testid="location"`에 보인다.
- jsdom에는 카카오 SDK가 없다. 지도는 `src/test/fakeMapView.ts`의 `fakeMapLoader()`로 바꿔 끼운다.
  - 여행 화면 전체를 띄우는 테스트는 `vi.mock("../map/kakaoMapView")`로 `loadKakaoMap`을 바꾼다.
- 접속 상태는 `src/test/awarenessPair.ts`의 `createAwarenessGroup(n)`으로 기기 여러 대를 흉내 낸다. 끝에 `destroyAwareness`를 부른다.
- 핀 페이지의 동시 편집은 jsdom에서 BlockNote 편집기 둘을 문서 둘에 붙여 시험한다(`pinPage/pageCollab.test.ts`). 사진 블록의 주소 채우기와 지우기도 여기서 본다. 틀 넣기와 되돌리기는 `pinPage/pageTemplates.test.ts`에, 저장한 틀의 바꾸기·거르기·넣기는 `pinPage/templateBlocks.test.ts`에 있다.

## 접근성 점검 (결정 0111)

규칙은 `docs/mockups/design-rules.md`의 '접근성'이다. 자동 점검은 axe(`axe-core`)로 한다.

- 화면 시험은 `src/test/axe.ts`의 `axeViolations()`로 본다. `expect(await axeViolations()).toEqual([])`로 쓴다. 실패하면 규칙과 요소가 보인다.
  - 지도 밖 화면은 `src/App.a11y.test.tsx`, 여행 지도 화면은 `src/tripMap/TripMapScreen.a11y.test.tsx`다. 여행 지도 화면은 견본 여행(`DemoPage`)으로 띄운다.
  - 새 화면, 새 패널, 새 다이얼로그를 만들면 여기에 한 단계를 더한다.
  - jsdom에서는 대비, 문서 제목, 문서 언어를 끈다. 브라우저 E2E(`e2e/a11y.e2e.ts`)가 본다.
  - jsdom은 CSS를 읽지 않아 숨긴 것도 보인다. 그 순간 CSS가 숨기는 곳만 `axeViolations([선택자])`로 빼고 이유를 주석으로 적는다.
- 빼는 바깥 것(MapLibre 저작권 단추, BlockNote 편집기)은 `src/test/axeRules.ts`의 `AXE_EXCLUDE`에 이유와 함께 둔다. 우리 코드는 빼지 않고 고친다.
- 단추 이름은 보이는 글을 낱말 그대로 담는다(WCAG 2.5.3). axe는 낱말 단위로 견주므로 `3곳`은 보이는 `3`과 맞지 않는다. 숫자와 단위를 띄우거나 보이는 숫자를 그대로 이름에 넣는다.
- 여행 지도 화면은 `<main className="trip-screen">`이다. 일정 카드는 이름 붙은 `<section>`(`일정`, 휴대폰은 `일정 시트`)이다. `<aside>`로 바꾸지 않는다. `<main>` 안의 `<aside>`는 위반이다.
- 여행 지도 화면 맨 앞의 `일정으로 건너뛰기`(`.skip-link`)는 DOM에서 지도가 일정보다 앞이라 둔다. 누르면 일정 카드로 초점을 옮긴다.
- 키보드 흐름(여행 열기 → 장소 검색 → 핀 카드 → 투표)은 브라우저에서 키보드만으로 확인한다. axe는 초점 순서를 보지 않는다.

## E2E (`e2e/`)

브라우저 E2E는 숙소 고르기, 여행 관리, 해외 여행, 장면 세 개와 접근성 점검 하나를 둔다(`docs/workflow.md`). 무엇이 진짜이고 무엇이 가짜인지는 [결정 0041](../docs/decisions/0041-lodging-e2e-real-servers-fake-outside.md)에, 가짜 카카오 로그인은 [결정 0052](../docs/decisions/0052-owner-e2e-fake-kakao-login.md)에, 해외 여행 장면과 나란히 돌리기는 [결정 0109](../docs/decisions/0109-e2e-overseas-scene-parallel-workers.md)에, 접근성 점검은 [결정 0111](../docs/decisions/0111-accessibility-axe-checks.md)에 있다.

- 처음 한 번은 `web/`과 `realtime/`에서 `npm ci`를 하고, `web/`에서 `npx playwright install --only-shell chromium`으로 브라우저를 받는다. Docker가 켜져 있고 JDK 21이 있어야 한다.
- `npm run e2e`가 PostgreSQL 컨테이너, 가짜 카카오, API 서버, 실시간 서버, 화면을 띄우고 끝나면 치운다. 개발 DB와 루트 `.env`는 쓰지 않는다.
- 포트는 화면 5177, API 8094, 실시간 1244, 가짜 카카오 8194, DB 5444다. 이미 쓰고 있으면 시작하지 않는다.
- 장면(파일)마다 작업자 하나로 나란히 돈다(`workers: 3`). 서버는 한 벌을 같이 쓴다.
  - 장면끼리 여행, 카카오 계정, 참여자가 겹치지 않게 쓴다. 로그인하는 장면은 `fakes/kakaoLogin.ts`에 계정을 따로 더한다. 탈퇴하면 그 계정의 여행이 모두 지워진다.
  - 한 장면 안은 차례로 돈다. 작은 기능은 새 장면보다 가까운 장면에 단계(`test.step`)로 더한다. 장면마다 로그인과 입장을 되풀이하지 않는다.
  - 장면을 더하면 `playwright.config.ts`의 `workers`도 늘린다.
- 한 장면만 돌릴 때는 `npm run e2e -- owner`처럼 파일 이름을 준다.
- 실패하면 `npx playwright show-report`로 trace와 화면 사진을 본다. 서버 로그는 `e2e/logs/`에 있다.
- 파일 이름은 `*.e2e.ts`다. Vitest는 `src/`의 `*.test.ts(x)`만 돌린다.
- 요소는 역할과 이름으로 찾는다. 고정된 시간을 기다리지 않고 화면 상태를 기다린다.
- 화면 글을 바꾸면 이 테스트의 글도 같이 바꾼다.
- 카카오 SDK에서 새로 쓰는 것이 생기면 `kakao.d.ts`와 함께 `e2e/fakes/kakaoMapSdk.js`에도 더한다.
- 새 바깥 주소를 부르면 테스트가 실패한다. 브라우저가 부르면 `browser.ts`의 `replaceOutside`에, API 서버가 부르면 `fakes/`의 가짜 서버와 `stack.ts`의 환경 변수에 더한다. 카카오톡 공유 SDK처럼 SRI가 붙어 가짜를 줄 수 없는 것은 막기만 하고 적지 않는다(결정 0107).
- 해외 지도는 진짜 MapLibre로 그린다. 헤드리스 크롬도 WebGL(SwiftShader)이 된다. 스타일(`tiles.openfreemap.org`)만 바탕색 하나로 바꿔 타일을 받지 않는다. 핀은 HTML 요소라 이름(`aria-label`)으로 찾는다.
  - 가까운 핀은 한 묶음으로 합쳐진다(`CLUSTER_RADIUS_PX`). 지어낸 해외 장소는 지역 확대(`REGION_LEVEL`)에서 떨어져 보이게 둔다.
- API 서버가 부르는 Photon, Nominatim, Frankfurter는 가짜 카카오 서버가 같은 포트에서 답한다(`fakes/world.ts`). 경로(`/api`, `/reverse`, `/search`, `/v2/rate/…`)가 카카오와 겹치지 않는다.

## 성능 재기 (`perf/`)

`docs/product.md`의 품질 기준(핀 300개, 접속 10명)을 잰다. 숫자만 적고 느려도 실패하지 않는다. CI에서 돌리지 않는다. 결과와 이유는 [결정 0046](../docs/decisions/0046-fit-known-pins-first-when-many-places.md)에 있다.

- 처음에는 `npx playwright install chromium`으로 브라우저를 받는다. E2E가 쓰는 `--only-shell` 브라우저와 다르다.
- `npm run perf`가 DB 컨테이너(`tripcanvas-perf-postgres`), 가짜 카카오 로컬, 세 서버를 띄우고 끝나면 치운다. 개발 DB는 쓰지 않는다.
- 지도는 진짜 카카오 지도다. 루트 `.env`의 `VITE_KAKAO_JS_KEY`를 쓴다. 등록한 주소에서만 떠서 화면 포트가 5173이다. 개발 서버를 끄고 돌린다. 나머지 포트는 `perf/settings.ts`에 있다.
- 장소 검색은 가짜 서버가 60ms 늦게 답한다. 진짜 검색의 하루 한도를 쓰지 않는다.
- 결과는 `perf/results/{PERF_NAME}.json`과 화면 사진이다. 커밋하지 않는다.
- 환경 변수로 바꾼다. `PERF_REPEAT`(되풀이 횟수, 기본 5), `PERF_NAME`(결과 이름), `PERF_WEB=dev`(개발 서버로 재기), `PERF_MAP=fake`(키 없이 가짜 지도로 재기), `PERF_COMMENTS`(댓글 수, 기본 1,000).
- 한 장면만 잴 때는 `npm run perf -- -g "phone: 지도"`처럼 이름을 준다.
- 여행을 한 번 열 때 장소 검색을 181번 부른다. 기본 설정은 한 사람이 24번 열어 약 4,300번이라 호출 한도(8,000번, 결정 0045)에 걸리지 않는다. `PERF_REPEAT`가 11을 넘으면 걸린다.
- 같은 컴퓨터에서 다른 일이 돌면 숫자가 두 배까지 달라진다. 전후를 견줄 때는 번갈아 잰다.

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
