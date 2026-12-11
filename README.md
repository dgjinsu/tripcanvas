# 트립캔버스 (TripCanvas)

여럿이 한 지도에 동시에 들어와 장소를 모으고, 투표로 정하고, 날짜별 동선까지 같이 짜는 여행 계획 웹 서비스.

> 지금은 설계 단계다. 코드는 아직 없고 문서와 화면 시안만 있다.

## 무엇이 다른가

- **정하는 과정을 지도에서 한다.** 각자 찾은 링크를 붙여 넣으면 후보 핀이 되고, 숙소는 표로 비교하고, 투표로 확정하면 동선이 된다. 카톡에 링크를 쌓아 둘 일이 없다.
- **가입 없이 들어온다.** 초대 링크와 닉네임만 있으면 투표까지 한다.
- **피그마처럼 같이 짠다.** 누가 어디를 보는지, 무엇을 추가하는지 지도 위에서 실시간으로 보인다.
- **국내 장소 검색이 정확하다.** 카카오 장소 검색을 쓴다.

## 기술 구성

| 부분 | 쓰는 것 |
| --- | --- |
| 화면 | React + TypeScript + Vite, 카카오맵 JS SDK |
| 동시 편집 | Yjs, BlockNote |
| 실시간 서버 | Hocuspocus (Node) |
| API 서버 | Spring Boot + JPA |
| 저장 | PostgreSQL, S3 호환 파일 저장소 |
| 배포 | 서버 한 대 + Docker Compose, GitHub Actions |

## 폴더

```
web/        화면 (React)                 — M2에서 만든다
api/        API 서버 (Spring Boot)       — M2에서 만든다
realtime/   실시간 서버 (Hocuspocus)     — M2에서 만든다
infra/      Docker Compose, Nginx        — M2에서 만든다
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

M2(뼈대)에서 채운다.
