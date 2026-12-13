# realtime/

실시간 서버다. Hocuspocus(Node, TypeScript)로 Yjs 문서를 퍼뜨린다. 지금은 뼈대만 있다. 토큰 확인과 PostgreSQL 저장은 #8에서 넣는다.

## 명령

이 폴더에서 실행한다. Node 24와 npm을 쓴다(`.nvmrc`).

| 명령 | 하는 일 |
| --- | --- |
| `npm ci` | 의존성 설치 |
| `npm run dev` | 파일이 바뀌면 다시 뜨는 서버. 루트 `.env`가 있으면 읽는다 |
| `npm run build` | `dist/`로 컴파일 |
| `npm start` | 빌드한 서버 실행 |
| `npm test` | Vitest 한 번 실행 |
| `npm run lint` | ESLint와 Prettier 검사 |
| `npm run format` | Prettier로 고치기 |
| `npm run typecheck` | 테스트까지 포함한 타입 검사 |

## 환경 변수

| 이름 | 기본값 | 뜻 |
| --- | --- | --- |
| `REALTIME_PORT` | `1234` | 서버가 받을 포트 |

값은 루트 `.env`에 둔다. 새 변수는 루트 `.env.example`의 `# --- 실시간 서버 ---` 구역에 넣는다.

## 폴더

```
src/
  index.ts    시작점. 설정을 읽고 서버를 띄운다
  config.ts   환경 변수 읽기
  server.ts   Hocuspocus 서버 만들기
  *.test.ts   테스트. 소스 옆에 둔다
```

## 규칙

루트 `CLAUDE.md`의 '어기면 안 되는 규칙' 중 이 폴더에 걸리는 것이다.

- **실시간 서버는 문서를 퍼뜨리고 저장만 한다.** 핀, 투표, 확정의 규칙은 `web/src/collab/`에 있다. 서버가 문서를 읽고 고치지 않는다.
- **접속 상태(awareness)는 저장하지 않는다.** 커서, 보는 영역, 드래그 중 위치는 메모리에서만 오간다.
- **토큰은 서명만 확인한다.** 보기 권한이면 읽기 전용 연결로 받는다. #8에서 넣는다(`docs/architecture.md`의 '로그인과 권한').

서버 설정이나 저장 방식을 바꾸면 `docs/architecture.md`를 같이 고친다.
