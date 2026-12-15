# infra/

Docker Compose 파일이 둘 있다.

| 파일 | 쓰는 곳 | 띄우는 것 |
| --- | --- | --- |
| `docker-compose.yml` | 개발 | PostgreSQL, 사진 저장소(RustFS) |
| `compose.prod.yml` | 운영 서버 | Nginx(화면), API 서버, 실시간 서버, PostgreSQL, 사진 저장소, 백업, 인증서, 모니터링 |

개발 방법은 바로 아래 '개발 DB'에 있다. 운영은 그 아래 '운영' 부터 읽는다.

## 개발 DB

### 처음 한 번

루트 `.env.example`을 루트 `.env`로 복사하고 `POSTGRES_PASSWORD`를 채운다. 값은 아무거나 된다. 사진 저장소 키(`S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`)는 개발용 기본값이 들어 있다.

```bash
cp .env.example .env
```

### 명령

모두 저장소 루트에서 돌린다. Compose는 `infra/` 옆의 `.env`를 찾으므로 `--env-file .env`로 루트 파일을 알려 준다.

| 하는 일 | 명령 |
| --- | --- |
| DB와 사진 저장소 띄우기 | `docker compose --env-file .env -f infra/docker-compose.yml up -d` |
| 상태 보기 | `docker compose --env-file .env -f infra/docker-compose.yml ps` |
| 로그 보기 | `docker compose --env-file .env -f infra/docker-compose.yml logs -f postgres` |
| psql로 붙기 | `docker compose --env-file .env -f infra/docker-compose.yml exec postgres psql -U tripcanvas -d tripcanvas` |
| DB 내리기 (데이터는 남는다) | `docker compose --env-file .env -f infra/docker-compose.yml down` |
| 초기화 (데이터를 지운다) | `docker compose --env-file .env -f infra/docker-compose.yml down -v` |

- psql 명령의 `-U`, `-d`는 `.env`의 `POSTGRES_USER`, `POSTGRES_DB`와 같아야 한다. 위는 기본값이다.
- 데이터는 Docker 볼륨 `tripcanvas_postgres-data`, 사진은 `tripcanvas_rustfs-data`에 남는다. 초기화하면 볼륨까지 지운다.
- 포트는 `127.0.0.1:${POSTGRES_PORT}`와 `127.0.0.1:9000`(사진 저장소, `S3_PORT`로 바꾼다)에만 연다. 다른 기기에서는 붙지 못한다.
- 사진 저장소는 RustFS(S3 호환)다([결정 0034](../docs/decisions/0034-photo-upload-through-api-rustfs.md)). API 서버만 붙고 브라우저는 닿지 않는다. 버킷은 API 서버가 처음 올릴 때 만든다.
- 사진 저장소 키가 `.env`에 없으면 `docker-compose.yml`의 개발용 기본값(`tripcanvas-dev`)으로 뜬다. API 서버는 `.env`의 키로 붙으므로, 예전 `.env`를 쓰면 `.env.example`의 `S3_*` 줄을 옮겨 적는다. 그 전에는 사진 API만 502다.
- 이미 띄운 개발 구성에 사진 저장소를 더하려면 같은 명령을 다시 돌린다.
- `.env`의 `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`는 볼륨을 처음 만들 때만 쓰인다. 바꾸면 초기화해야 적용된다. 사진 저장소 키도 같다.

### 테이블

테이블은 Compose가 아니라 API 서버가 만든다. DB를 띄우고 `api/`에서 `./gradlew bootRun`을 돌리면 Flyway가 테이블을 만든다. 실시간 서버도 같은 DB의 `yjs_document`를 쓴다.

## 운영

서버 한 대에 모두 올린다([결정 0001](../docs/decisions/0001-self-hosted-hocuspocus.md)). 구성과 정한 이유는 [결정 0030](../docs/decisions/0030-monitoring-inside-server-only.md), [0031](../docs/decisions/0031-nginx-certbot-ghcr-ssh-deploy.md), [0032](../docs/decisions/0032-daily-pg-dump-on-server.md), [0034](../docs/decisions/0034-photo-upload-through-api-rustfs.md)에 있다.

```
인터넷 ──80/443──▶ nginx ─┬─ 화면 빌드 결과 (이미지 안)
                          ├─ /api, /oauth2, /login/oauth2 ──▶ api:8080 ──▶ postgres
                          │                                      └──▶ rustfs:9000 (사진)
                          └─ /realtime (WebSocket) ─────────▶ realtime:1234 ──▶ postgres
certbot ── 인증서를 받아 nginx에 넣는다
backup ── 매일 pg_dump ──▶ 서버의 backups/
prometheus ◀── api:8081 지표, postgres-exporter
alloy ── 컨테이너 로그 ──▶ loki
grafana (서버의 127.0.0.1:3000) ◀── prometheus, loki
```

- 바깥에 여는 포트는 80과 443뿐이다. Grafana, Prometheus, Loki, DB는 바깥에서 닿지 않는다.
- 컨테이너 네트워크는 넷이다. `edge`(Nginx, API, 실시간 서버, certbot)만 바깥과 통한다. `db`, `storage`(API와 사진 저장소), `monitoring`은 바깥으로 나가지 못한다.
- Nginx는 요청 본문을 1MB까지 받는다. 사진 올리기(`/api/trips/{id}/photos`)만 6MB까지 받는다.
- 공유받기 주소(`/share?text=...`)에는 사람이 공유한 글이 있다. Nginx는 이 주소를 접근 로그에 남기지 않고, `Referrer-Policy: strict-origin`으로 다음 요청의 Referer에도 싣지 않는다([결정 0039](../docs/decisions/0039-web-share-target-without-service-worker.md)).
- 앱 이미지 셋은 루트가 아닌 사용자로 돈다. Nginx도 그래서 컨테이너 안에서는 8080·8443을 받는다.
- 운영 값은 서버의 `.env` 하나에 둔다. 루트 `.env.example`의 모든 구역을 채운다. 맨 아래 '운영 서버' 구역이 운영에만 쓰는 값이다.

### 파일

| 파일 | 하는 일 |
| --- | --- |
| `compose.prod.yml` | 운영 구성 |
| `deploy.sh` | 서버에서 새 이미지로 바꾼다. GitHub Actions가 부른다 |
| `nginx/` | Nginx 설정 템플릿, 프록시 머리글, 시작 스크립트 |
| `certbot/certbot.sh` | 인증서 받기·갱신. 로컬은 자체 서명 |
| `backup/` | 백업과 되살리기 스크립트 |
| `prometheus/`, `loki/`, `alloy/`, `grafana/` | 모니터링 설정과 대시보드 |
| `compose.local.yml`, `local.env` | 운영 구성을 내 PC나 CI에서 돌려 볼 때만 쓴다 |
| `smoke-test.sh` | 띄운 운영 구성을 바깥에서 두드려 본다 |

## 서버 준비 (처음 한 번)

1. **서버를 빌린다.** Ubuntu 24.04, 메모리 4GB 이상을 권한다. 컨테이너 메모리 한도의 합이 약 4.1GB다. 한도라서 실제로 쓰는 양은 이보다 적다. 사진이 쌓이므로 디스크도 넉넉히 둔다(여행 하나에 최대 500MB).
2. **도메인을 서버에 잇는다.** 도메인의 DNS에 서버 공인 IP로 A 레코드를 만든다. 예: `tripcanvas.example.com`.
3. **방화벽에서 22, 80, 443만 연다.** 80은 인증서 확인과 HTTPS로 보내기에 쓴다.
4. **Docker를 깐다.** Docker 공식 문서의 Ubuntu 설치 방법을 따른다. `docker compose version`이 2.20 이상이어야 한다.
5. **배포용 사용자와 SSH 키를 만든다.** 내 PC에서 배포 전용 키를 만들고 서버의 배포 사용자에게 공개 키를 넣는다. 이 사용자는 `docker` 그룹에 넣는다.

   ```bash
   ssh-keygen -t ed25519 -f tripcanvas-deploy -C tripcanvas-deploy -N ""
   # 서버에서: sudo adduser deploy && sudo usermod -aG docker deploy
   # tripcanvas-deploy.pub의 내용을 서버의 /home/deploy/.ssh/authorized_keys에 넣는다
   ```

6. **서버에 `.env`를 만든다.** 배포 폴더(기본 `~/tripcanvas`)에 둔다. 루트 `.env.example`을 복사해 모두 채운다.

   ```bash
   mkdir -p ~/tripcanvas && chmod 700 ~/tripcanvas
   nano ~/tripcanvas/.env   # .env.example 내용을 붙여 넣고 채운다
   chmod 600 ~/tripcanvas/.env
   ```

   - `JWT_SECRET`, `POSTGRES_PASSWORD`, `GRAFANA_ADMIN_PASSWORD`, `S3_SECRET_ACCESS_KEY`는 새로 만든다. 예: `openssl rand -base64 48`. `S3_ACCESS_KEY_ID`는 아무 이름이나 된다.
   - `S3_ENDPOINT`는 읽지 않는다. Compose가 `http://rustfs:9000`으로 정한다.
   - `DOMAIN=tripcanvas.example.com`, `PUBLIC_ORIGIN=https://tripcanvas.example.com`, `CERT_MODE=letsencrypt`, `LETSENCRYPT_EMAIL=내 메일`.
   - `VITE_KAKAO_JS_KEY`는 서버 `.env`에 넣어도 쓰이지 않는다. 화면 이미지를 빌드할 때 박히므로 GitHub 저장소 변수에 넣는다.

7. **카카오 개발자 콘솔에 운영 주소를 더한다.**
   - [카카오 로그인] Redirect URI: `https://{도메인}/login/oauth2/code/kakao`
   - [플랫폼 > Web] 사이트 도메인: `https://{도메인}` (지도 JS SDK 키가 이 도메인에서만 돈다)
   - 개발 주소(`http://localhost:5173`)는 그대로 둔다.

## 자동 배포 (GitHub Actions)

`.github/workflows/deploy.yml`이 돈다. `main`에 `api/`, `realtime/`, `web/`, `infra/`가 바뀐 커밋이 들어오면:

1. 이미지 셋을 빌드해 GHCR에 올린다. 태그는 커밋 SHA와 `latest`다.
   - `ghcr.io/{owner}/tripcanvas-api`, `-realtime`, `-web`
2. 저장소 변수 `DEPLOY_ENABLED`가 `true`면 서버에 SSH로 붙는다.
   - 이 폴더의 운영 파일을 서버의 배포 폴더에 덮어쓴다. 서버의 `.env`와 `backups/`는 건드리지 않는다.
   - 그 작업의 토큰으로 GHCR에 잠깐 로그인해 이미지를 받고 `deploy.sh {SHA}`를 돌린다.
   - 모든 컨테이너의 헬스 체크가 통과해야 성공이다.

Actions 탭의 deploy에서 **Run workflow**로 손으로 돌릴 수도 있다.

### 저장소에 넣을 값

[Settings > Secrets and variables > Actions]에 넣는다. 배포 단계는 `production` 환경을 쓰므로 환경 Secrets에 넣어도 된다.

| 종류 | 이름 | 값 |
| --- | --- | --- |
| Secret | `DEPLOY_HOST` | 서버 주소(IP나 도메인) |
| Secret | `DEPLOY_USER` | 배포 사용자. 예: `deploy` |
| Secret | `DEPLOY_SSH_KEY` | 배포 전용 개인 키(`tripcanvas-deploy` 파일 내용 전체) |
| Secret | `DEPLOY_KNOWN_HOSTS` | 서버 지문. 내 PC에서 `ssh-keyscan -t ed25519 {서버 주소}`의 출력 |
| Variable | `DEPLOY_ENABLED` | `true`. 서버를 준비하기 전에는 넣지 않는다. 그동안은 이미지만 올린다 |
| Variable | `VITE_KAKAO_JS_KEY` | 카카오 JavaScript 키. 브라우저로 가는 값이라 Secret이 아니다 |
| Variable | `DEPLOY_PORT` | SSH 포트. 비우면 22 |
| Variable | `DEPLOY_PATH` | 서버의 배포 폴더. 비우면 배포 사용자 홈의 `tripcanvas` |

- GHCR 이미지는 비공개로 생긴다. 서버는 배포 중에만 로그인하므로 따로 토큰을 둘 필요가 없다.
- 운영 비밀 값(JWT, DB, 카카오 REST 키)은 GitHub에 두지 않는다. 서버의 `.env`에만 있다.

## 첫 배포

1. 위 '서버 준비'와 '저장소에 넣을 값'을 마친다.
2. Actions에서 deploy를 **Run workflow**로 돌린다.
3. 처음에는 certbot이 임시 자체 서명 인증서로 Nginx를 띄우고, Let's Encrypt에서 인증서를 받는다. 받으면 1분 안에 Nginx가 새 인증서를 읽는다.
4. `https://{도메인}`을 열어 화면이 뜨는지, 카카오 로그인이 되는지 본다.
5. 서버에서 상태를 본다.

   ```bash
   cd ~/tripcanvas
   docker compose -f compose.prod.yml ps
   docker compose -f compose.prod.yml logs certbot
   ```

### 손으로 배포하기, 되돌리기

서버에서 돌린다. GHCR 로그인이 필요하면 `read:packages` 권한의 개인 토큰으로 `docker login ghcr.io`를 먼저 한다.

| 하는 일 | 명령 |
| --- | --- |
| 최신(`latest`)으로 | `sh ~/tripcanvas/deploy.sh` |
| 이전 커밋으로 되돌리기 | `sh ~/tripcanvas/deploy.sh {커밋 SHA}` |
| 지금 띄운 태그 보기 | `cat ~/tripcanvas/.deployed-tag` |
| 한 서비스 로그 보기 | `docker compose -f compose.prod.yml logs -f api` |

- 되돌려도 DB 마이그레이션은 되돌아가지 않는다. 새 마이그레이션이 든 배포를 되돌리면 API 서버가 뜨지 않을 수 있다. 그때는 백업으로 되살린다.

## 인증서

- `certbot` 컨테이너가 맡는다(`certbot/certbot.sh`). webroot 방식이라 80번 포트로 확인한다.
- 12시간마다 갱신을 시도한다. 만료 30일 전부터 실제로 갱신된다.
- 새 인증서는 `certs` 볼륨에 복사된다. Nginx가 1분마다 파일 시각을 보고 바뀌면 설정을 다시 읽는다. 컨테이너를 다시 띄우지 않는다.
- 받기에 실패하면 10분마다 다시 한다. 로그(`logs certbot`)에 이유가 남는다. DNS가 서버를 가리키는지, 80번 포트가 열렸는지 본다.
- 처음 설정이 맞는지 확인할 때는 `.env`에 `LETSENCRYPT_STAGING=1`을 넣는다. Let's Encrypt는 실패를 많이 하면 한동안 막는다. 확인한 뒤에는 값을 지우고 `letsencrypt` 볼륨을 지워 다시 받는다.
- Let's Encrypt 인증서일 때만 HSTS를 보낸다.

## 백업과 복구

- `backup` 컨테이너가 매일 `BACKUP_TIME`(기본 04:00, 서버 시각)에 `pg_dump`로 덤프를 뜬다.
- 덤프는 배포 폴더의 `backups/{DB}-{날짜}-{시각}.dump`에 쌓인다. `BACKUP_KEEP_DAYS`일(기본 14일)이 지나면 지운다.
- 덤프는 같은 서버에 있다. 서버 디스크를 잃으면 함께 잃는다. 가끔 내 PC로 받아 둔다.

  ```bash
  scp -r deploy@{서버}:tripcanvas/backups ./tripcanvas-backups
  ```

- **사진 파일은 덤프에 들어가지 않는다.** 사진 저장소의 `rustfs-data` 볼륨에 있다([결정 0034](../docs/decisions/0034-photo-upload-through-api-rustfs.md)). 덤프에는 사진의 크기와 주인(`photo` 테이블)만 있다.
- 사진은 볼륨을 통째로 묶어 받는다. 사진은 바뀌지 않아서 돌아가는 중에 묶어도 된다. 그 순간 올리던 사진 하나만 빠질 수 있다.

  ```bash
  # 서버에서: backups/photos-{날짜}.tar.gz를 만든다
  docker run --rm -v tripcanvas-prod_rustfs-data:/data:ro -v ~/tripcanvas/backups:/out alpine \
    tar czf /out/photos-$(date +%Y%m%d).tar.gz -C /data .
  # 되살리기: rustfs를 내리고 볼륨을 새로 만들어 푼 뒤 다시 띄운다. 지금 사진은 모두 바뀐다
  docker compose -f compose.prod.yml rm -sf rustfs
  docker volume rm tripcanvas-prod_rustfs-data
  docker run --rm -v tripcanvas-prod_rustfs-data:/data -v ~/tripcanvas/backups:/in alpine \
    tar xzf /in/photos-{날짜}.tar.gz -C /data
  docker compose -f compose.prod.yml up -d --wait rustfs
  ```

- `backups/`의 오래된 `photos-*.tar.gz`는 자동으로 지우지 않는다. 받아 둔 뒤 손으로 지운다.

모두 서버의 배포 폴더(`~/tripcanvas`)에서 돌린다.

| 하는 일 | 명령 |
| --- | --- |
| 지금 백업 | `docker compose -f compose.prod.yml exec backup sh /opt/tripcanvas/backup.sh now` |
| 백업 목록 | `ls -lh backups/` |
| 덤프가 멀쩡한지 확인 (임시 DB에 되살려 보고 지운다) | `docker compose -f compose.prod.yml exec backup sh /opt/tripcanvas/restore.sh --check {파일 이름}` |

### 되살리기

운영 DB를 덤프 시점으로 되돌린다. 그 뒤에 바뀐 내용은 사라진다.

```bash
cd ~/tripcanvas
C="docker compose -f compose.prod.yml"
$C exec backup sh /opt/tripcanvas/backup.sh now                 # 지금 상태도 한 번 떠 둔다
$C stop api realtime                                            # 쓰는 쪽을 멈춘다
$C exec backup sh /opt/tripcanvas/restore.sh {파일 이름}         # 한 트랜잭션으로 바꾼다. 실패하면 그대로다
$C up -d --wait api realtime
```

- 실시간 서버를 멈춰야 한다. 메모리에 든 문서가 되살린 저장본을 다시 덮어쓰기 때문이다.
- 편집 권한으로 들어왔던 브라우저는 여행 문서를 IndexedDB에 들고 있다. 다시 연결하면 그 내용이 서버에 합쳐진다. 그래서 문서는 덤프 시점보다 새 내용이 다시 들어올 수 있다. 여행·참여자·초대(API 서버의 표)는 덤프 시점 그대로다.

## 모니터링 보기

Grafana는 서버의 `127.0.0.1:3000`에만 열린다. 내 PC에서 SSH 터널로 본다.

```bash
ssh -L 3000:127.0.0.1:3000 deploy@{서버}
```

터널을 연 채로 http://localhost:3000 을 열고 `admin`과 `.env`의 `GRAFANA_ADMIN_PASSWORD`로 로그인한다. 첫 화면이 '트립캔버스 운영' 대시보드다.

| 줄 | 보는 것 | 원본 |
| --- | --- | --- |
| 상태 | API 서버·DB가 켜졌는지, 5xx 비율, DB 크기 | Prometheus |
| API 서버 | 초당 요청 수, 경로별 응답 시간 p95, JVM 힙, DB 연결, CPU | Spring Actuator (`api:8081/actuator/prometheus`) |
| API 서버 | 카카오 로컬 API 호출 수. 장소 API 요청 수로 센다. 무료 한도는 하루 10만 건이다 | Spring Actuator |
| 로그 | 서비스별 오류 로그 수, API·실시간 서버·Nginx·백업·certbot 로그 | Loki (Alloy가 컨테이너 로그를 모은다) |

- 다른 로그는 왼쪽 메뉴 Explore에서 Loki를 고르고 `{service="realtime"} |= "거절"`처럼 찾는다. `service`는 Compose 서비스 이름이다.
- 지표는 15일, 로그는 14일 둔다.
- 실시간 서버는 아직 지표를 내지 않는다. 로그와 Nginx 접속 기록으로 본다.
- 대시보드는 `grafana/dashboards/tripcanvas.json`에서 온다. 화면에서 고친 것은 저장되지 않는다. 고치려면 화면에서 JSON을 내보내 이 파일을 바꾼다.

## 운영 구성을 로컬에서 돌려 보기

서버 없이 같은 구성을 내 PC에서 띄운다. 이미지를 이 저장소에서 빌드하고, 인증서는 자체 서명이고, 값은 `local.env`의 가짜 값이다. 개발 서버(5173, 8080, 1234)와 개발 DB(5432)와 겹치지 않는 포트를 쓴다.

| 주소 | 가는 곳 |
| --- | --- |
| https://localhost:8443 | 화면, API, 실시간 서버 (브라우저가 인증서 경고를 띄운다) |
| http://localhost:8081 | HTTPS로 보낸다 |
| http://127.0.0.1:3001 | Grafana (`admin` / `local.env`의 `GRAFANA_ADMIN_PASSWORD`) |

저장소 루트에서 돌린다. PowerShell이면 `$C` 대신 명령을 그대로 이어 쓴다.

```bash
C="docker compose -p tripcanvas-local --env-file infra/local.env -f infra/compose.prod.yml -f infra/compose.local.yml"
$C up -d --build --wait     # 빌드하고 띄운다 (처음 몇 분)
sh infra/smoke-test.sh      # 바깥에서 두드려 본다
$C down -v                  # 내리고 볼륨까지 지운다
```

- `smoke-test.sh`는 HTTPS, HTTP→HTTPS, API 응답, 로그인 리다이렉트 주소, `/actuator` 차단, WebSocket 연결, 링크 미리보기의 내부망 차단, 사진 올리기와 받기(2MB, Nginx → API → RustFS), Prometheus·Loki 수집, 대시보드, 백업과 복구 확인을 본다.
- 덤프는 `infra/backups-local/`에 쌓인다. git에 올라가지 않는다.
- 카카오 로그인과 지도까지 보려면 진짜 키가 든 루트 `.env`를 뒤에 하나 더 준다(`--env-file infra/local.env --env-file .env`). 카카오 콘솔에 `https://localhost:8443`도 더해야 한다.
- PR에서 `infra/`나 Dockerfile을 바꾸면 CI(`.github/workflows/infra.yml`)가 같은 일을 한다.
