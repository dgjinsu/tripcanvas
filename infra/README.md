# infra/

로컬 개발용 Docker Compose가 있다. 지금은 PostgreSQL만 띄운다. API 서버, 실시간 서버, Nginx 컨테이너는 M6(배포)에서 붙인다.

## 처음 한 번

루트 `.env.example`을 루트 `.env`로 복사하고 `POSTGRES_PASSWORD`를 채운다. 값은 아무거나 된다.

```bash
cp .env.example .env
```

## 명령

모두 저장소 루트에서 돌린다. Compose는 `infra/` 옆의 `.env`를 찾으므로 `--env-file .env`로 루트 파일을 알려 준다.

| 하는 일 | 명령 |
| --- | --- |
| DB 띄우기 | `docker compose --env-file .env -f infra/docker-compose.yml up -d` |
| 상태 보기 | `docker compose --env-file .env -f infra/docker-compose.yml ps` |
| 로그 보기 | `docker compose --env-file .env -f infra/docker-compose.yml logs -f postgres` |
| psql로 붙기 | `docker compose --env-file .env -f infra/docker-compose.yml exec postgres psql -U tripcanvas -d tripcanvas` |
| DB 내리기 (데이터는 남는다) | `docker compose --env-file .env -f infra/docker-compose.yml down` |
| 초기화 (데이터를 지운다) | `docker compose --env-file .env -f infra/docker-compose.yml down -v` |

- psql 명령의 `-U`, `-d`는 `.env`의 `POSTGRES_USER`, `POSTGRES_DB`와 같아야 한다. 위는 기본값이다.
- 데이터는 Docker 볼륨 `tripcanvas_postgres-data`에 남는다. 초기화하면 볼륨까지 지운다.
- 포트는 `127.0.0.1:${POSTGRES_PORT}`에만 연다. 다른 기기에서는 붙지 못한다.
- `.env`의 `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`는 볼륨을 처음 만들 때만 쓰인다. 바꾸면 초기화해야 적용된다.

## 테이블

테이블은 Compose가 아니라 API 서버가 만든다. DB를 띄우고 `api/`에서 `./gradlew bootRun`을 돌리면 Flyway가 `trip`, `participant`, `invite`, `yjs_document`를 만든다. 실시간 서버도 같은 DB의 `yjs_document`를 쓴다.
