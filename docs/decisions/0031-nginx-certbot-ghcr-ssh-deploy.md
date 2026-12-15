# 0031. 화면 이미지의 Nginx가 맨 앞에 서고, 인증서는 certbot webroot로, 배포는 GHCR과 SSH로 한다

- 상태: 결정
- 날짜: 2026-12-15

## 배경

M6에서 서버 한 대에 세 서버를 올리고 HTTPS로 연다(#24). 정해야 했던 것은 아래다.

- 화면 빌드 결과를 누가 내주고, 누가 API와 WebSocket을 넘길까.
- 인증서를 어떻게 받고 갱신할까. 도메인이 없는 지금은 어떻게 같은 구성을 돌려 볼까.
- GitHub Actions에서 서버로 어떻게 배포할까. 비밀 값은 어디에 둘까.

## 결정

### Nginx

- 화면 이미지(`web/Dockerfile`)가 Nginx 이미지다. 빌드 결과를 담고, 이 Nginx가 맨 앞에서 80·443을 받는다. Nginx 컨테이너는 하나다.
- 이미지 혼자서는 화면만 내준다. 운영 설정(`infra/nginx/`)은 Compose가 붙이고, 뜰 때 템플릿에서 만든다.
- 루트가 아닌 사용자로 돌린다(`nginx-unprivileged`). 컨테이너 안에서는 8080·8443을 받고, 서버의 80·443을 잇는다.
- 경로를 바꾸지 않고 넘긴다. `/api/`, `/oauth2/`, `/login/oauth2/`는 `api:8080`, `/realtime`은 `realtime:1234`다(결정 0014).
- 업스트림 이름은 요청 때마다 Docker DNS로 푼다. API 서버가 다시 뜨는 중에도 Nginx는 뜬다.
- 브라우저가 연 주소를 `Host`와 `X-Forwarded-Host`로, https를 `X-Forwarded-Proto`로 넘긴다. API 서버는 `server.forward-headers-strategy=framework`로 읽는다. 그래서 카카오 Redirect URI가 `https://{도메인}/login/oauth2/code/kakao`가 된다. 세션 쿠키에는 `Secure`를 붙인다.
- 모르는 이름으로 온 요청은 끊는다. HSTS는 Let's Encrypt 인증서일 때만 보낸다.

### 인증서

- `certbot` 컨테이너가 webroot 방식으로 받는다. 80번의 `/.well-known/acme-challenge/`만 Nginx가 파일로 내준다.
- 처음에는 임시 자체 서명 인증서로 Nginx를 띄우고, 그 뒤에 받는다. 인증서가 없으면 Nginx가 뜨지 않기 때문이다.
- 받은 인증서는 `certs` 볼륨에 Nginx 사용자(uid 101) 소유로 복사한다. Nginx가 1분마다 파일 시각을 보고 바뀌면 설정을 다시 읽는다.
- 12시간마다 갱신을 시도한다.
- 로컬과 CI는 `CERT_MODE=self-signed`로 같은 구성을 돌린다.

### 배포

- `main`에 들어오면 이미지 셋을 GHCR에 올린다. 태그는 커밋 SHA와 `latest`다.
- 저장소 변수 `DEPLOY_ENABLED`가 `true`일 때만 서버에 SSH로 배포한다. `infra/`의 운영 파일을 tar로 보내고 서버의 `deploy.sh {SHA}`를 부른다.
- 서버는 그 작업의 `GITHUB_TOKEN`으로 GHCR에 잠깐 로그인한다. 끝나면 로그아웃한다.
- 운영 비밀 값(JWT, DB, 카카오 REST 키, Grafana)은 서버의 `.env`에만 둔다. GitHub에는 SSH 접속 값만 둔다.
- 서버 지문(`DEPLOY_KNOWN_HOSTS`)을 미리 넣고 모르는 서버에는 붙지 않는다.
- 되돌리기는 이전 SHA로 `deploy.sh`를 다시 부른다.

## 이유

- Nginx 하나로 화면과 프록시를 함께 하면 컨테이너와 설정이 하나 준다. 화면 버전과 프록시 설정이 같은 배포로 움직인다.
- certbot webroot는 Nginx를 멈추지 않고 받고 갱신한다. DNS 공급자의 API 키가 필요 없다.
- 개인 키는 루트만 읽게 저장된다. 루트가 아닌 Nginx가 읽으려면 복사해야 한다.
- 자체 서명으로 같은 스크립트를 돌리면 도메인 없이도 HTTPS, 리다이렉트 주소, 쿠키를 확인할 수 있다.
- GHCR은 저장소와 같은 권한으로 쓰고 따로 계정이 없다.
- 서버에서 빌드하지 않는다. 서버는 작고, 빌드 실패가 운영 중인 서버에 남지 않는다.
- 버린 선택지: Caddy나 Traefik이 인증서를 맡는다. 설정은 짧아지지만 Nginx 이미지 하나로 화면까지 내주는 구성이 깨지고, 문서에 적힌 Nginx와 달라진다.
- 버린 선택지: 비밀 값을 GitHub Secrets에 두고 배포 때 `.env`를 만든다. 비밀 값이 두 곳에 생기고, Actions 로그에 샐 길이 늘어난다.
- 버린 선택지: 서버에 git으로 받아 서버에서 빌드한다. 서버에 빌드 도구와 소스가 필요하다.

## 감수하는 것

- 도메인이 생기기 전에는 실제 Let's Encrypt 발급을 해 보지 못했다. 처음에는 `LETSENCRYPT_STAGING=1`로 확인한다.
- 처음 발급까지는 브라우저가 경고를 띄운다(몇 초 ~ 몇 분).
- 배포하는 동안 API 서버가 다시 떠서 몇 초 동안 502가 난다. 실시간 서버도 다시 떠서 연결이 끊겼다 다시 붙는다. 무중단 배포는 하지 않는다.
- 이전 SHA로 되돌려도 DB 마이그레이션은 되돌아가지 않는다.
- 서버의 `.env`를 잃으면 다시 만들어야 한다. `JWT_SECRET`이 바뀌면 모든 참여자가 다시 들어와야 한다.
