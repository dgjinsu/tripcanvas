# 트립캔버스 (TripCanvas)

여럿이 한 지도에 동시에 들어와 장소를 모으고, 투표로 정하고, 날짜별 동선까지 같이 짜는 여행 계획 웹 서비스.

> MVP(F-01 ~ F-13)와 2단계의 따라가기, 오늘 모드, 구간 이동 시간까지 만들었다. 기능 목록은 [docs/product.md](docs/product.md)에 있다.

## 무엇이 다른가

- **정하는 과정을 지도에서 한다.** 각자 찾은 링크를 붙여 넣으면 후보 핀이 되고, 숙소는 표로 비교하고, 투표로 확정하면 동선이 된다. 카톡에 링크를 쌓아 둘 일이 없다.
- **가입 없이 들어온다.** 초대 링크와 닉네임만 있으면 투표까지 한다.
- **피그마처럼 같이 짠다.** 누가 어디를 보는지, 무엇을 추가하는지 지도 위에서 실시간으로 보인다.
- **국내 장소 검색이 정확하다.** 카카오 장소 검색을 쓴다.

첫 화면의 `견본 여행 둘러보기`(`/demo`)를 누르면 로그인 없이 만져 볼 수 있다.

## 기술 구성

| 부분 | 쓰는 것 |
| --- | --- |
| 화면 | React + TypeScript + Vite, 카카오맵 JS SDK |
| 동시 편집 | Yjs, BlockNote |
| 실시간 서버 | Hocuspocus (Node) |
| API 서버 | Spring Boot + JPA |
| 저장 | PostgreSQL, S3 호환 파일 저장소 |
| 배포 | 서버 한 대 + Docker Compose, GitHub Actions, Grafana (Prometheus·Loki) |

## 폴더

```
web/        화면 (React)
api/        API 서버 (Spring Boot)
realtime/   실시간 서버 (Hocuspocus)
infra/      Docker Compose, Nginx, 모니터링, 백업, 배포
docs/       설계 문서, 결정 기록, 화면 시안
```

## 문서

- [docs/product.md](docs/product.md) — 무엇을 만드는가
- [docs/architecture.md](docs/architecture.md) — 어떻게 구성하는가
- [docs/realtime.md](docs/realtime.md) — 실시간 협업 규칙
- [docs/plan.md](docs/plan.md) — 개발 순서와 완료 기준
- [docs/workflow.md](docs/workflow.md) — 개발 방식
- [docs/decisions/](docs/decisions/) — 결정 기록
- [docs/mockups/](docs/mockups/) — 화면 시안과 시안 규칙

## 실행 방법

Node 24와 npm, JDK 21, Docker가 필요하다. 명령은 저장소 루트에서 시작한다.

1. `.env.example`을 `.env`로 복사하고 아래 값을 채운다. 하나라도 비어 있으면 서버가 뜨지 않거나 지도가 나오지 않는다. 자세한 것은 파일의 주석에 있다.
   - `POSTGRES_PASSWORD`: 아무 값이나 된다.
   - `JWT_SECRET`: 32바이트 이상의 아무 값이다.
   - `VITE_KAKAO_JS_KEY`, `KAKAO_REST_API_KEY`, `KAKAO_CLIENT_SECRET`: 카카오 개발자 콘솔에서 받는다.
   - `S3_*`: 예시 값을 그대로 둔다. 비우면 사진 올리기만 되지 않는다.
   - `PLACE_EXTRACT_API_KEY`: 비워 둔다. 채우면 AI 장소 뽑기가 켜지고 부를 때마다 Anthropic 요금이 든다(결정 0081).

   ```bash
   cp .env.example .env
   ```

2. PostgreSQL과 사진 저장소를 띄운다.

   ```bash
   docker compose --env-file .env -f infra/docker-compose.yml up -d
   ```

3. API 서버를 띄운다. 처음 뜰 때 Flyway가 테이블을 만든다. http://localhost:8080/actuator/health 가 `UP`을 돌려주면 된다.

   ```bash
   cd api && ./gradlew bootRun
   ```

4. 다른 터미널에서 실시간 서버를 띄운다. `ws://localhost:1234`에서 받는다.

   ```bash
   cd realtime && npm ci && npm run dev
   ```

5. 다른 터미널에서 화면을 띄우고 http://localhost:5173 을 연다.

   ```bash
   cd web && npm ci && npm run dev
   ```

- Windows PowerShell에서는 `./gradlew` 대신 `.\gradlew.bat`을 쓴다.
- DB 내리기와 초기화는 [infra/README.md](infra/README.md)에 있다.
- 폴더별 명령과 규칙은 [web/CLAUDE.md](web/CLAUDE.md), [realtime/CLAUDE.md](realtime/CLAUDE.md), [api/CLAUDE.md](api/CLAUDE.md)에 있다.
