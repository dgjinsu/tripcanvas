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

서버 한 대에 모두 올린다([결정 0001](../docs/decisions/0001-self-hosted-hocuspocus.md)). 구성과 정한 이유는 [결정 0030](../docs/decisions/0030-monitoring-inside-server-only.md), [0031](../docs/decisions/0031-nginx-certbot-ghcr-ssh-deploy.md), [0032](../docs/decisions/0032-daily-pg-dump-on-server.md), [0034](../docs/decisions/0034-photo-upload-through-api-rustfs.md), [0042](../docs/decisions/0042-trip-photo-cleanup-and-backup.md), [0043](../docs/decisions/0043-readable-backups-and-whole-schema-restore.md), [0054](../docs/decisions/0054-csp-config-redeploy-and-heartbeat.md)에 있다.

```
인터넷 ──80/443──▶ nginx ─┬─ 화면 빌드 결과 (이미지 안)
                          ├─ /api, /oauth2, /login/oauth2 ──▶ api:8080 ──▶ postgres
                          │                                      └──▶ rustfs:9000 (사진)
                          └─ /realtime (WebSocket) ─────────▶ realtime:1234 ──▶ postgres
certbot ── 인증서를 받아 nginx에 넣는다
backup ── 매일 pg_dump와 사진 목록 ──▶ 서버의 backups/
photo-backup ── 목록의 새 사진을 rustfs에서 ──▶ 서버의 backups/photos/
prometheus ◀── api:8081 지표, postgres-exporter
alloy ─┬─ 컨테이너 로그 ──▶ loki
       └─ 서버 디스크, nginx·realtime·loki 두드려 보기 ──▶ prometheus
grafana (서버의 127.0.0.1:3000) ◀── prometheus, loki
        └─ 경보 ──▶ Discord 웹훅 (주소를 넣었을 때만)
heartbeat ── nginx·api·realtime이 정상이면 ──▶ 바깥 감시 서비스 (주소를 넣었을 때만)
```

- 바깥에 여는 포트는 80과 443뿐이다. Grafana, Prometheus, Loki, DB는 바깥에서 닿지 않는다.
- 컨테이너 네트워크는 여섯이다. `edge`(Nginx, API, 실시간 서버, certbot, heartbeat)와 `grafana`(Grafana만)가 바깥과 통한다. `db`, `storage`(API, 사진 저장소, 사진 백업), `monitoring`, `probe`(Alloy가 Nginx와 실시간 서버를 두드리는 곳)는 바깥으로 나가지 못한다.
- Nginx는 요청 본문을 1MB까지 받는다. 사진 올리기(`/api/trips/{id}/photos`)만 6MB까지 받는다.
- 공유받기 주소(`/share?text=...`)에는 사람이 공유한 글이 있다. Nginx는 이 주소를 접근 로그에 남기지 않고, `Referrer-Policy: strict-origin`으로 다음 요청의 Referer에도 싣지 않는다([결정 0039](../docs/decisions/0039-web-share-target-without-service-worker.md)).
- 공유는 `POST /share`로 온다. 서비스 워커가 받으므로 보통 Nginx까지 오지 않는다. 서비스 워커 없이 오면 Nginx가 몸을 버리고 `/share?failed=1`로 보낸다. 이 경로만 몸 크기를 보지 않는다([결정 0083](../docs/decisions/0083-share-photos-post-share-target.md)).
- 여행 기록 주소(`/recap/{토큰}`)는 토큰이 곧 열쇠다. Nginx는 `Referrer-Policy: strict-origin`과 `X-Robots-Tag: noindex, nofollow, noarchive`를 붙인다([결정 0082](../docs/decisions/0082-trip-recap-saved-summary-link.md)).
- 초대 코드, 여행 기록 토큰, API 주소의 `?` 뒤는 접근 로그에 `***`로 남는다. `/api`와 `/realtime`의 오류 로그는 `crit`부터만 남는다. 뒤 서버가 죽은 것은 접근 로그의 502로 본다([결정 0051](../docs/decisions/0051-realtime-limits-origin-and-log-masking.md)).
- 실시간 서버는 `Origin`과 `Host`가 다르면 403을 준다. 앞에 다른 프록시를 둘 때 `Host`를 바꾸지 않는다.
- Nginx가 화면이 불러올 수 있는 주소를 정한 머리글(CSP)을 붙인다. 처음에는 막지 않고 브라우저 콘솔에만 적는다. 아래 '스크립트 CSP 켜기'를 본다.
- 화면의 서비스 워커(`/sw.js`)는 캐시하지 않는다(`Cache-Control: no-cache`). 파일 이름이 늘 같아서 오래 두면 새 화면을 배포해도 옛 껍데기를 계속 준다([결정 0077](../docs/decisions/0077-offline-view-service-worker-and-saved-trip.md)).
- 서비스 워커가 글꼴을 받아 두려고 `fonts.googleapis.com`, `fonts.gstatic.com`을 부른다. 그래서 CSP의 `connect-src`에 두 주소가 있다. 서비스 워커 자체는 `worker-src 'self'`로 우리 주소의 것만 받는다.
- 해외 여행의 지도(MapLibre)는 `tiles.openfreemap.org`에서 지도 그림을 fetch로 받는다. 그래서 `connect-src`에 이 주소도 있다. MapLibre의 워커는 우리 주소에서 내준다([결정 0087](../docs/decisions/0087-overseas-maplibre-openfreemap-photon.md)).
- 초대 링크의 카카오톡 공유는 카카오 JavaScript SDK(`t1.kakaocdn.net`)를 쓴다. 데스크톱은 공유 창으로 `sharer.kakao.com`에 폼을 보내고, 휴대폰은 `kapi.kakao.com`에 메시지를 확인받는다. 그래서 `form-action`과 `connect-src`에 두 주소가 있다([결정 0107](../docs/decisions/0107-invite-qr-kakao-share-web-share.md)).
- API 서버는 해외 장소 검색과 해외 숙소의 가까운 역을 `PHOTON_URL`의 Photon 서버에 묻는다([결정 0106](../docs/decisions/0106-overseas-nearest-station-photon-railway.md)). `.env`에 없으면 공개 서버(`https://photon.komoot.io`)이고, 빈 값이면 해외 검색과 가까운 역을 끈다.
- API 서버는 가계부의 환율을 `EXCHANGE_RATE_URL`의 Frankfurter 서버에 묻는다. `.env`에 없으면 공개 서버(`https://api.frankfurter.dev`)이고, 빈 값이면 환율 불러오기를 끈다([결정 0094](../docs/decisions/0094-ledger-currency-row-rate-krw-settlement.md)). 화면은 바깥 주소를 부르지 않아서 CSP는 그대로다.
- 한글이 든 해외 검색어는 `NOMINATIM_URL`의 Nominatim 서버에 묻는다([결정 0096](../docs/decisions/0096-korean-overseas-search-nominatim.md)). `.env`에 없으면 공개 서버(`https://nominatim.openstreetmap.org`)이고, 빈 값이면 한국어 검색만 끈다. 브라우저는 부르지 않아서 CSP는 그대로다.
- 앱 이미지 셋은 루트가 아닌 사용자로 돈다. Nginx도 그래서 컨테이너 안에서는 8080·8443을 받는다.
- 운영 값은 서버의 `.env` 하나에 둔다. 루트 `.env.example`의 모든 구역을 채운다. 맨 아래 '운영 서버' 구역이 운영에만 쓰는 값이다.

### 파일

| 파일 | 하는 일 |
| --- | --- |
| `compose.prod.yml` | 운영 구성 |
| `deploy.sh` | 서버에서 새 이미지로 바꾼다. GitHub Actions가 부른다 |
| `nginx/` | Nginx 설정 템플릿, 프록시 머리글, 시작 스크립트 |
| `certbot/certbot.sh` | 인증서 받기·갱신. 로컬은 자체 서명 |
| `backup/` | 백업과 되살리기 스크립트. DB는 `backup.sh`·`restore.sh`, 사진은 `photos.sh`다 |
| `heartbeat/heartbeat.sh` | 앱이 정상이면 바깥 감시 서비스에 알린다 |
| `prometheus/`, `loki/`, `alloy/`, `grafana/` | 모니터링 설정, 대시보드, 경보 규칙 |
| `compose.local.yml`, `local.env` | 운영 구성을 내 PC나 CI에서 돌려 볼 때만 쓴다 |
| `smoke-test.sh` | 띄운 운영 구성을 바깥에서 두드려 본다 |

## 서버 준비 (처음 한 번)

1. **서버를 빌린다.** Ubuntu 24.04, 메모리 4GB 이상을 권한다. 컨테이너 메모리 한도의 합이 약 4.3GB다. 한도라서 실제로 쓰는 양은 이보다 적다. 사진이 쌓이므로 디스크도 넉넉히 둔다(여행 하나에 최대 500MB이고, 백업까지 두 벌이다).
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
   - `ALERT_WEBHOOK_URL`은 경보를 받을 Discord 웹훅 주소다. 비워 둬도 된다. 만드는 방법은 아래 '경보'에 있다.
   - `HEARTBEAT_URL`은 바깥 감시 서비스가 준 주소다. 비워 둬도 된다. 만드는 방법은 아래 '바깥 감시'에 있다.
   - `CSP_MODE`는 `report`로 둔다.
   - `KAKAO_ADMIN_KEY`는 카카오 콘솔 [앱 > 앱 키]의 Admin 키다. 탈퇴한 사람의 카카오 연결을 끊을 때 쓴다([결정 0089](../docs/decisions/0089-account-delete-owned-trips-then-unlink.md)). 비우면 끊기만 건너뛴다.
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`는 댓글 알림(웹 푸시)의 키다([결정 0092](../docs/decisions/0092-comment-push-asked-by-web-sent-by-api.md)). 저장소를 받은 PC에서 `node infra/vapid-keys.mjs`로 만들고 나온 두 줄을 붙여 넣는다. 둘 다 비우면 알림만 꺼진다. 하나만 넣거나 짝이 틀리면 api가 뜨지 않는다. 한 번 넣은 키는 바꾸지 않는다. 바꾸면 모든 기기의 구독이 끊기고, 여행을 다시 열 때 새로 받는다.
   - `VAPID_SUBJECT`는 푸시 서비스가 문제를 알릴 연락처다. `mailto:내 메일`로 둔다. 비우면 `PUBLIC_ORIGIN`을 쓴다.
   - `PHOTON_URL`은 해외 장소 검색 서버다. 공개 서버를 쓰면 `https://photon.komoot.io` 그대로 둔다. 직접 띄웠으면 그 주소를 넣는다.
   - `EXCHANGE_RATE_URL`은 가계부 환율 서버다. 공개 서버를 쓰면 `https://api.frankfurter.dev` 그대로 둔다.
   - `NOMINATIM_URL`은 한국어로 찾는 해외 장소 검색 서버다. 공개 서버를 쓰면 `https://nominatim.openstreetmap.org` 그대로 둔다. `NOMINATIM_EMAIL`에는 공개 서버가 연락할 메일 주소를 넣는다. 비워도 된다.
   - `VITE_KAKAO_JS_KEY`는 서버 `.env`에 넣어도 쓰이지 않는다. 화면 이미지를 빌드할 때 박히므로 GitHub 저장소 변수에 넣는다. 운영자 값 셋(`VITE_OPERATOR_NAME`, `VITE_CONTACT_EMAIL`, `VITE_HOSTING_PROVIDER`)도 같다.
   - `BACKUP_KEEP_DAYS`를 바꾸면 화면의 개인정보 처리방침(`web/src/legal/PrivacyPage.tsx`)의 14일도 고친다(결정 0090).

7. **카카오 개발자 콘솔에 운영 주소를 더한다.**
   - [카카오 로그인] Redirect URI: `https://{도메인}/login/oauth2/code/kakao`
   - [앱] > [플랫폼 키] > [JavaScript 키] > [JavaScript SDK 도메인]: `https://{도메인}` (지도와 카카오톡 공유의 JS SDK 키가 이 도메인에서만 돈다)
   - [앱] > [제품 링크 관리] > [웹 도메인]: `https://{도메인}` (카카오톡으로 보낸 초대의 링크와 단추, [결정 0107](../docs/decisions/0107-invite-qr-kakao-share-web-share.md)). `localhost`는 카카오가 막아 두어 등록할 수 없다.
   - 개발 주소(`http://localhost:5173`)는 JavaScript SDK 도메인에 그대로 둔다.

## 자동 배포 (GitHub Actions)

`.github/workflows/deploy.yml`이 돈다. `main`에 `api/`, `realtime/`, `web/`, `infra/`가 바뀐 커밋이 들어오면:

1. 이미지 셋을 빌드해 GHCR에 올린다. 태그는 커밋 SHA와 `latest`다.
   - `ghcr.io/{owner}/tripcanvas-api`, `-realtime`, `-web`
2. 저장소 변수 `DEPLOY_ENABLED`가 `true`면 서버에 SSH로 붙는다.
   - 이 폴더의 운영 파일을 서버의 배포 폴더에 덮어쓴다. 서버의 `.env`와 `backups/`는 건드리지 않는다.
   - 그 작업의 토큰으로 GHCR에 잠깐 로그인해 이미지를 받고 `deploy.sh {SHA}`를 돌린다.
   - `prometheus`, `loki`, `alloy`, `grafana`, `heartbeat`는 그 폴더의 파일이 바뀌었을 때만 새로 만든다. 자료는 볼륨에 있어 남는다.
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
| Variable | `VITE_OPERATOR_NAME` | 약관과 개인정보 처리방침의 운영자 이름. 비우면 그 줄을 숨긴다(결정 0090) |
| Variable | `VITE_CONTACT_EMAIL` | 문의 메일. 비우면 문의 줄과 단추를 숨긴다 |
| Variable | `VITE_HOSTING_PROVIDER` | 서버 호스팅 업체. 개인정보 처리방침의 맡기는 회사 표에 들어간다. 비우면 그 줄을 숨긴다 |
| Variable | `DEPLOY_PORT` | SSH 포트. 비우면 22 |
| Variable | `DEPLOY_PATH` | 서버의 배포 폴더. 비우면 배포 사용자 홈의 `tripcanvas` |

- GHCR 이미지는 비공개로 생긴다. 서버는 배포 중에만 로그인하므로 따로 토큰을 둘 필요가 없다.
- 운영 비밀 값(JWT, DB, 카카오 REST 키와 어드민 키)은 GitHub에 두지 않는다. 서버의 `.env`에만 있다.

## 첫 배포

1. 위 '서버 준비'와 '저장소에 넣을 값'을 마친다.
2. Actions에서 deploy를 **Run workflow**로 돌린다.
3. 처음에는 certbot이 임시 자체 서명 인증서로 Nginx를 띄우고, Let's Encrypt에서 인증서를 받는다. 받으면 1분 안에 Nginx가 새 인증서를 읽는다.
4. `https://{도메인}`을 열어 화면이 뜨는지, 카카오 로그인이 되는지 본다. 아래 '스크립트 CSP 켜기'도 이때 한다.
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

### 스크립트 CSP 켜기

CSP는 화면이 어느 주소의 스크립트와 사진을 불러올 수 있는지 브라우저에 알려 주는 머리글이다([결정 0054](../docs/decisions/0054-csp-config-redeploy-and-heartbeat.md)). 누가 화면에 스크립트를 몰래 넣어도 브라우저가 돌리지 않는다. 운영 주소에서 카카오 지도를 본 적이 없어서 처음에는 막지 않고 적기만 한다(`CSP_MODE=report`).

1. 운영 주소를 열고 브라우저 개발자 도구의 콘솔을 켠다.
2. 여행 지도, 장소 검색, 핀 페이지와 사진, 링크 붙여넣기, 카카오 로그인, `/share`를 써 본다. 개발자 도구의 Application 탭에서 서비스 워커가 `activated`인지 보고, Network 탭의 `Offline`으로 연 적 있는 여행을 다시 열어 본다.
3. 콘솔에서 `Content Security Policy`를 찾는다. **지도를 열 때마다 `Evaluating a string as JavaScript`가 하나 나오는 것은 정상이다.** 카카오 지도 SDK가 옛 브라우저인지 보는 코드이고, 막혀도 지도는 뜬다.
4. 다른 위반이 없으면 서버 `.env`에 `CSP_MODE=enforce`를 넣고 배포 폴더에서 아래를 돌린다.

   ```bash
   export IMAGE_TAG=$(cat .deployed-tag)
   docker compose -f compose.prod.yml up -d --no-deps nginx
   ```

5. 다시 2번을 해 본다. 안 되는 것이 있으면 `report`로 되돌리고 같은 명령을 돌린다.

- 다른 위반이 있으면 그 주소가 정말 필요한지 보고 `nginx/nginx-start.sh`의 정책에 더한다.
- 지도가 어느 날 갑자기 뜨지 않으면 카카오가 SDK 주소를 바꿨을 수 있다. 콘솔에서 막힌 주소를 보고, 고칠 때까지 `report`로 되돌린다.
- 다른 사이트가 우리 화면을 틀 안에 넣는 것은 `CSP_MODE`와 상관없이 늘 막는다.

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

- `backups/`는 배포 사용자의 그룹만 읽는다(권한 750, [결정 0043](../docs/decisions/0043-readable-backups-and-whole-schema-restore.md)). 서버의 다른 사용자는 열지 못한다. 배포 사용자의 기본 그룹에 다른 사람을 넣지 않는다.
- 배포 사용자도 읽기만 한다. 파일은 컨테이너의 `postgres`(uid 70)가 쓰고 지운다.
- **사진은 `photo-backup` 컨테이너가 받는다**([결정 0042](../docs/decisions/0042-trip-photo-cleanup-and-backup.md)). 덤프에는 사진의 크기와 주인(`photo` 테이블)만 있다.
  - `backup`이 덤프를 뜬 뒤 그 덤프의 사진 목록을 적는다. `photo-backup`이 목록을 보고 백업에 없는 사진만 받는다. 보통 20초 안에 시작한다.
  - 저장소가 꺼져 있으면 10분마다 다시 한다.
  - 사진은 한 벌만 두고 모든 덤프가 나눠 쓴다. 덤프가 지워져 아무도 쓰지 않게 된 사진은 다음 백업 때 지운다.
  - 지운 여행의 사진은 저장소에서 한 시간쯤 뒤에, 백업에서는 `BACKUP_KEEP_DAYS`일이 지난 뒤에 사라진다.

| `backups/` 안 | 내용 |
| --- | --- |
| `{DB}-{날짜}-{시각}.dump` | DB 덤프 |
| `photos/files/trips/{여행 id}/` | 사진. 원본 파일 그대로다 |
| `photos/lists/{덤프 이름}.list` | 그 덤프에 든 사진의 이름과 크기. 손으로 지우지 않는다. 지우면 그 사진이 백업에서 빠진다 |
| `photos/lists/{덤프 이름}.done` | 그 목록의 사진을 받았다는 표시 |

모두 서버의 배포 폴더(`~/tripcanvas`)에서 돌린다.

| 하는 일 | 명령 |
| --- | --- |
| 지금 백업 | `docker compose -f compose.prod.yml exec backup sh /opt/tripcanvas/backup.sh now` |
| 사진도 기다리지 않고 지금 받기 (위 명령 다음에) | `docker compose -f compose.prod.yml exec photo-backup sh /opt/tripcanvas/photos.sh now` |
| 백업 목록 | `ls -lh backups/` |
| 덤프가 멀쩡한지, 운영 DB와 버전이 다른지 확인 (임시 DB에 되살려 보고 지운다) | `docker compose -f compose.prod.yml exec backup sh /opt/tripcanvas/restore.sh --check {파일 이름}` |
| 덤프의 사진이 백업에 모두 있는지 확인 | `docker compose -f compose.prod.yml exec photo-backup sh /opt/tripcanvas/photos.sh check {파일 이름}` |

### 되살리기

운영 DB와 사진을 덤프 시점으로 되돌린다. 그 뒤에 바뀐 내용은 사라진다.

```bash
cd ~/tripcanvas
C="docker compose -f compose.prod.yml"
export IMAGE_TAG=$(cat .deployed-tag)                           # 지금 배포한 이미지로 다시 띄운다
$C exec backup sh /opt/tripcanvas/restore.sh --check {파일 이름}  # 덤프가 멀쩡한지, 무엇이 달라지는지 본다
$C exec backup sh /opt/tripcanvas/backup.sh now                 # 지금 상태도 한 번 떠 둔다
$C stop api realtime                                            # 쓰는 쪽을 멈춘다
$C exec backup sh /opt/tripcanvas/restore.sh {파일 이름}         # 한 트랜잭션으로 바꾼다. 실패하면 그대로다
$C exec photo-backup sh /opt/tripcanvas/photos.sh restore {파일 이름}  # 저장소에 없는 사진을 넣는다
$C up -d --wait api realtime
```

- `IMAGE_TAG`를 빼면 Compose가 `latest` 이미지를 찾는다. 서버에는 배포한 SHA 태그만 있어서 API 서버가 뜨지 않는다.
- 옛 버전의 덤프도 되살아난다. 운영 DB를 비우고 덤프를 넣으므로 덤프를 뜬 뒤에 생긴 표는 사라진다. 그 뒤 API 서버가 뜨면서 빠진 마이그레이션을 이어서 적용한다. `--check`가 사라지는 표와 다시 적용할 마이그레이션을 미리 적는다.
- 이전 커밋의 이미지로 되돌리면서 되살릴 때는 마지막 줄 대신 `sh deploy.sh {커밋 SHA}`를 돌린다.
- 덤프를 SQL로 풀어 컨테이너의 `/tmp`에 잠깐 둔다. 서버 디스크에 압축을 푼 DB만큼의 자리가 있어야 한다. 끝나면 지운다.
- 실시간 서버를 멈춰야 한다. 메모리에 든 문서가 되살린 저장본을 다시 덮어쓰기 때문이다.
- 편집 권한으로 들어왔던 브라우저는 여행 문서를 IndexedDB에 들고 있다. 다시 연결하면 그 내용이 서버에 합쳐진다. 그래서 문서는 덤프 시점보다 새 내용이 다시 들어올 수 있다. 여행·참여자·초대(API 서버의 표)는 덤프 시점 그대로다.
- 사진 되살리기는 저장소의 파일을 지우지 않는다. 이미 있는 사진은 건너뛰므로 여러 번 돌려도 된다.
- 백업에 빠진 사진이 있으면 나머지를 넣은 뒤 빠진 이름을 적고 실패로 끝난다.

사진 저장소만 잃었을 때는 DB를 두고 사진만 되살린다. 가장 최근 덤프의 이름을 준다.

```bash
export IMAGE_TAG=$(cat .deployed-tag)
$C stop api                                                     # 사진을 올리지 못하게 한다
$C rm -sf rustfs && docker volume rm tripcanvas-prod_rustfs-data  # 망가진 볼륨을 지운다. 되돌릴 수 없다
$C up -d --wait rustfs
$C exec photo-backup sh /opt/tripcanvas/photos.sh restore {파일 이름}
$C up -d --wait api
```

### 주인 없는 사진 찾기

여행을 지우면 API 서버가 사진 파일도 지운다. 아래 두 경우의 파일은 자동으로 지우지 않는다.

- 이 기능(결정 0042)이 들어가기 전에 지운 여행의 파일
- DB를 덤프 시점으로 되살렸을 때, 그 뒤에 만든 여행의 파일

저장소의 여행 폴더 중 DB에 없는 것을 찾는다. 저장소를 먼저 보고 DB를 본다. 거꾸로 하면 그 사이 만든 여행이 섞인다.

```bash
$C exec -T photo-backup rclone lsf --dirs-only storage:tripcanvas-photos/trips | tr -d '/' | sort > in-storage.txt
$C exec -T postgres psql -U tripcanvas -d tripcanvas -Atc \
  "select id from trip union select trip_id from trip_photo_cleanup" | sort > in-db.txt
comm -23 in-storage.txt in-db.txt                               # 주인 없는 여행 id
```

- `in-db.txt`가 비었거나 이상하게 짧으면 멈춘다. DB를 잘못 본 것이다.
- 하나씩 확인하고 지운다. 되돌릴 수 없다.

  ```bash
  $C exec photo-backup rclone purge storage:tripcanvas-photos/trips/{여행 id}
  ```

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
- 실시간 서버는 아직 지표를 내지 않는다. 로그와 Nginx 접속 기록으로 본다. 켜져 있는지는 Alloy가 30초마다 두드려 본다(`probe_success`).
- 대시보드는 `grafana/dashboards/tripcanvas.json`에서 온다. 화면에서 고친 것은 저장되지 않는다. 고치려면 화면에서 JSON을 내보내 이 파일을 바꾼다.

### 경보

문제가 생기면 Grafana가 Discord로 알린다([결정 0044](../docs/decisions/0044-grafana-alerts-to-discord-webhook.md)). 화면에서는 왼쪽 메뉴 Alerting에서 본다.

| 경보 | 무엇을 보나 | 울리면 할 일 |
| --- | --- | --- |
| 서비스가 응답하지 않는다 | `api`, `postgres`, `nginx`, `realtime`, `loki`, `alloy` 중 하나가 5분 동안 답하지 않는다 | `docker compose -f compose.prod.yml ps`로 상태를 보고 `logs --tail 100 {서비스}`로 이유를 찾는다. 배포 직후면 이전 커밋으로 되돌린다 |
| 지표를 볼 수 없다 | `prometheus`가 5분 동안 답하지 않는다. 그동안 서비스·디스크·인증서·오류 경보가 울리지 못한다 | `logs --tail 100 prometheus`로 이유를 찾는다 |
| 서버 디스크가 거의 찼다 | 디스크를 85% 넘게 쓴 채로 10분이 지났다 | `df -h`와 `docker system df`로 큰 것을 찾는다. 사진과 `backups/`를 먼저 본다 |
| HTTPS 인증서가 곧 끝난다 | 만료까지 10일이 남지 않은 채로 30분이 지났다 | `logs certbot`으로 갱신이 실패한 이유를 본다. DNS와 80번 포트를 확인한다 |
| API 서버 오류가 늘었다 | 10분에 5xx가 5번 이상인 상태가 2분 이어진다. 카카오 실패는 빼고 센다 | Explore에서 `{service="api"}` 로그를 본다. 502면 사진 저장소(`rustfs`)를 먼저 본다 |
| 카카오 호출이 계속 실패한다 | 10분에 장소 API(검색, 주소, 가까운 역, 이동 시간)가 3번 이상 실패하고 성공보다 많은 상태가 5분 이어진다 | `{service="api"} \|= "카카오 로컬 API"` 로그의 상태 코드를 본다. 401이면 REST 키, 429면 하루 한도, 시간 초과면 카카오 장애다 |
| DB 백업이 하루 넘게 없다 | 26시간 동안 '덤프를 떴다' 로그가 없다 | `ls -lh backups/`와 `logs backup`을 본다. 바로 손으로 한 번 백업한다 |
| 백업이 실패했다 | DB나 사진 백업의 마지막 결과가 실패인 채로 15분이 지났다 | `logs backup photo-backup`으로 이유를 본다. 고친 뒤 손으로 한 번 백업한다 |

- **받는 곳 만들기:** Discord에서 내 서버의 채널 설정 > 연동 > 웹후크에서 새로 만들고 주소를 복사한다. 서버 `.env`의 `ALERT_WEBHOOK_URL`에 넣고 배포 폴더에서 `docker compose -f compose.prod.yml up -d --no-deps grafana`를 돌린다. 이 주소를 아는 사람은 누구나 그 채널에 글을 쓸 수 있다.
- **잘 가는지 보기:** Grafana의 Alerting > Notification configuration > Contact points에서 Discord의 View를 열고 Test를 누른다.
- 주소를 비우면 경보가 화면에만 뜬다.
- 같은 경보는 한 통으로 묶는다. 풀리면 풀렸다고 알리고, 풀리지 않으면 하루에 한 번 다시 알린다.
- 배포하는 1~2분 동안 서버가 꺼져도 울리지 않는다.
- 손으로 돌린 백업(`exec ... backup.sh now`)은 컨테이너 로그에 남지 않는다. 그래서 백업 경보는 손으로 백업해도 다음 자동 백업이 성공할 때까지 남는다.
- 처음 띄운 서버는 26시간이 지나야 'DB 백업이 하루 넘게 없다'를 본다.
- 서버가 통째로 멈추면 이 경보도 오지 않는다. 아래 '바깥 감시'를 함께 쓴다.
- 규칙은 `grafana/provisioning/alerting/rules.yml`, 보내는 곳과 글은 `contact-points.yml`에 있다. 화면에서는 고치지 못한다.
- 설정 파일을 바꿔 배포하면 `deploy.sh`가 그 컨테이너만 새로 만든다. 서버에서 파일을 손으로 고쳤으면 `docker compose -f compose.prod.yml restart {서비스}`를 돌린다.
- 이 컨테이너들을 `deploy.sh` 없이 손으로 `up -d` 하면 설정 해시가 비어 한 번, 다음 배포 때 또 한 번 새로 만들어진다. 자료는 남는다.

### 바깥 감시

서버가 통째로 멈추거나 네트워크가 끊기면 Grafana도 알리지 못한다. 그래서 `heartbeat` 컨테이너가 1분마다 바깥 감시 서비스에 "살아 있다"고 알린다([결정 0054](../docs/decisions/0054-csp-config-redeploy-and-heartbeat.md)). 이 알림이 끊기면 감시 서비스가 나에게 알린다.

- 화면(Nginx와 인증서), API 서버와 DB, 실시간 서버가 모두 정상일 때만 알린다.
- 하나라도 답이 없으면 알리지 않고 `logs heartbeat`에 이유를 적는다. 그때는 위 '경보'도 함께 온다.

**할 일** ([healthchecks.io](https://healthchecks.io)를 예로 든다. 주소를 부르면 살아 있다고 보는 서비스면 된다)

1. 가입하고 Check를 하나 만든다. Schedule은 Simple, Period는 1 minute, Grace Time은 10 minutes로 둔다. 배포로 1~2분 꺼져도 울리지 않고, 멈추면 11분쯤 뒤에 온다.
2. Integrations에서 받을 곳(메일, Discord 등)을 정한다. 서버와 함께 멈추지 않는 곳이어야 한다.
3. Check의 Ping URL을 복사해 서버 `.env`의 `HEARTBEAT_URL`에 넣는다. 이 주소를 아는 사람은 서버가 멈춰도 살아 있다고 알릴 수 있으니 남에게 보이지 않는다.
4. 배포 폴더에서 아래를 돌린다. 마지막 줄이 `알렸다`면 된다.

   ```bash
   export IMAGE_TAG=$(cat .deployed-tag)
   docker compose -f compose.prod.yml up -d --no-deps heartbeat
   docker compose -f compose.prod.yml exec heartbeat sh /opt/tripcanvas/heartbeat.sh now
   ```

5. 정말 오는지 한 번 본다. `docker compose -f compose.prod.yml stop heartbeat`를 돌리고 11분쯤 기다려 알림을 받은 뒤 `start heartbeat`로 되돌린다.

- 주소를 비우면 아무것도 보내지 않는다.
- 감시 서비스로 가는 것은 빈 요청뿐이다. 그쪽은 서버의 IP와 알린 시각을 안다.
- 서버 안에서 확인하므로 DNS나 방화벽이 잘못돼 바깥에서만 닿지 않는 것은 모른다.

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

- `smoke-test.sh`는 HTTPS, HTTP→HTTPS, API 응답, 로그인 리다이렉트 주소, `/actuator` 차단, WebSocket 연결, 링크 미리보기의 내부망 차단, 사진 올리기와 받기(2MB, Nginx → API → RustFS), CSP 머리글과 `CSP_MODE` 바꾸기, `deploy.sh`가 설정이 바뀐 모니터링만 새로 만드는지, 바깥 감시 알림, Prometheus·Loki 수집, 대시보드, 경보 규칙, 백업과 복구를 본다. 덤프를 뜬 뒤 표를 하나 더 만들고 운영 DB를 덤프로 되살려 API 서버가 다시 뜨는지도 본다. 마지막에 사진 저장소의 볼륨을 지우고 백업에서 되살려 본다.
- 바깥 감시는 `compose.local.yml`의 가짜 주소(`heartbeat-sink`)가 받는다. 바깥으로 나가지 않는다.
- 덤프와 사진 백업은 `infra/backups-local/`에 쌓인다. git에 올라가지 않는다.
- 카카오 로그인과 지도까지 보려면 진짜 키가 든 루트 `.env`를 뒤에 하나 더 준다(`--env-file infra/local.env --env-file .env`). 카카오 콘솔에 `https://localhost:8443`도 더해야 한다.
- PR에서 `infra/`나 Dockerfile을 바꾸면 CI(`.github/workflows/infra.yml`)가 같은 일을 한다.
