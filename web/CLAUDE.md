# web/

화면이다. React + TypeScript + Vite로 만든 한 페이지 앱이다. 지금은 빈 화면 하나만 있다. 카카오맵, Yjs, BlockNote는 그 기능을 만들 때 의존성과 함께 넣는다.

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

## 환경 변수

- 루트 `.env`를 읽는다(`vite.config.ts`의 `envDir`). 이 폴더에 `.env`를 따로 두지 않는다.
- 브라우저 코드에는 `VITE_`로 시작하는 값만 들어간다. 빌드 결과에 그대로 박히므로 비밀 값에 `VITE_`를 붙이지 않는다.
- 새 변수는 루트 `.env.example` 끝의 `# --- 화면 ---` 구역에 넣는다. 구역이 없으면 만든다.

## 폴더

```
src/
  main.tsx      시작점
  App.tsx       첫 화면
  collab/       Yjs 문서를 읽고 쓰는 순수 함수. 화면 코드는 여기 넣지 않는다
  *.test.ts(x)  테스트. 소스 옆에 둔다
```

## Yjs 로직 (`src/collab/`)

- **Yjs 문서를 읽고 쓰는 코드는 모두 `src/collab/`에 둔다.** 컴포넌트는 이 함수들을 부르기만 하고 `Y.Map`, `Y.Doc`을 직접 고치지 않는다.
- **React, 카카오맵, DOM을 가져오지 않는 순수 함수로 쓴다.** 문서와 값을 받아 읽거나 쓴다.
- **사용자 동작 하나는 `doc.transact()` 한 번으로 쓴다.**
- **문서 두 개로 동시 편집을 흉내 낸 단위 테스트를 함께 쓴다.** 각자 고치고, `Y.applyUpdate`로 서로 합친 뒤, 결과와 두 문서가 같은지를 객체로 비교한다. 예시는 `docs/realtime.md`의 '테스트'에 있다.
- 투표, 확정, 숙소 확정, 순서 바꾸기, 핀 지우기는 이 테스트 없이 올리지 않는다.
- 이 폴더를 고쳤으면 PR 전에 `realtime-reviewer` 에이전트로 검토한다.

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
