# 0012. 환경 변수는 루트 `.env` 하나에 두고, 세 서버가 각자 읽는다

- 상태: 결정
- 날짜: 2026-12-14

## 배경

화면, 실시간 서버, API 서버, Docker Compose가 같은 값을 쓴다. DB 접속 정보는 Compose와 API 서버가 같이 쓴다. 토큰 비밀은 API 서버와 실시간 서버가 같이 쓴다. 이 값을 어디에 두고 어떻게 읽을지 정해야 했다.

## 결정

- 환경 변수는 저장소 루트의 `.env` 하나에 둔다. 예시는 `.env.example`이다.
- 화면은 Vite `envDir`로 읽는다.
- 실시간 서버는 `node --env-file-if-exists=../.env`로 읽는다.
- API 서버는 `spring.config.import: optional:file:../.env[.properties]`로 읽는다.
- Compose는 루트에서 `--env-file .env`를 붙여 읽는다.
- 같은 이름의 OS 환경 변수가 있으면 그 값이 이긴다.
- 변수 이름은 서버끼리 겹치지 않게 짓는다. 실시간 서버 포트는 `PORT`가 아니라 `REALTIME_PORT`다.

## 이유

- 같은 값을 한 곳에서만 고친다.
- dotenv 같은 의존성이 없다. Node 24, Vite, Spring Boot가 모두 직접 읽는다.
- 파일이 없어도 세 서버가 뜬다. 그래서 Docker와 CI(M6)는 환경 변수로 넘기면 된다.
- 버린 선택지: 폴더마다 `.env`를 둔다. 같은 비밀이 여러 파일에 생긴다.
- 버린 선택지: `infra/.env`에 둔다. Compose는 편하지만, 세 서버가 모두 `infra/`를 찾아가야 한다.

## 감수하는 것

- Compose 명령마다 `--env-file .env`를 붙여야 한다.
- API 서버는 이 파일을 properties 형식으로 읽는다. 값에 따옴표를 쓰면 따옴표까지 값이 된다.
- 경로가 실행 위치 기준이다. 서버는 자기 폴더에서 띄워야 한다.
- 루트 `.env`에 비밀이 모인다. 화면은 `VITE_`로 시작하는 값만 브라우저로 보낸다. 그래서 비밀 값에는 `VITE_`를 붙이지 않는다.
