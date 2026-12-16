# 0030. 모니터링은 같은 서버의 Prometheus·Loki·Grafana로 하고, 바깥에 열지 않는다

- 상태: 결정
- 날짜: 2026-12-15

## 배경

M6에서 운영 서버의 로그와 지표를 Grafana로 본다(#24). 무엇으로 모을지, 어디에 둘지, 관리 화면을 어떻게 지킬지 정해야 했다. API 서버의 Actuator는 헬스 체크만 열려 있었다.

## 결정

- 같은 서버의 Compose에 Prometheus, Loki, Alloy, Grafana, postgres-exporter를 함께 올린다.
- 지표: Prometheus가 API 서버의 `/actuator/prometheus`(Micrometer)와 postgres-exporter를 15초마다 긁는다. 15일 둔다.
- 로그: Alloy가 Docker에서 컨테이너 로그를 읽어 Loki로 보낸다. 라벨 `tripcanvas.logs=true`를 단 컨테이너만 읽는다. 14일 둔다.
- API 서버는 운영에서 관리 포트를 8081로 뗀다(`MANAGEMENT_SERVER_PORT`). Nginx는 `/api`, `/oauth2`, `/login/oauth2`만 8080으로 넘긴다. 그래서 `/actuator`는 바깥에서 닿지 않는다.
- `/actuator/prometheus`는 로그인 없이 부른다(`SecurityConfig`). 내부망의 Prometheus만 닿는다.
- 응답 시간 p95를 보려고 `http.server.requests`의 구간 개수(histogram)를 낸다.
- Grafana는 서버의 `127.0.0.1:3000`에만 연다. 내 PC에서는 SSH 터널로 본다. 로그인과 가입을 막고 관리자 비밀번호는 서버 `.env`에 둔다.
- Prometheus, Loki, DB는 바깥으로 나가지 못하는 Docker 네트워크(`internal`)에 둔다.
- 데이터 원본과 대시보드는 파일(`infra/grafana/`)로 올린다. 화면에서 고친 것은 남지 않는다.
- 카카오 로컬 API 호출 수는 장소 API 요청 수로 센다. 요청 하나가 카카오를 한 번 부른다. 카카오 클라이언트에 계측을 붙이지 않는다.

## 이유

- 서버 한 대, 사용자 열 명 남짓이다. 따로 관리하는 서비스(Grafana Cloud 등)는 계정과 비밀 값이 늘고, 로그가 바깥으로 나간다.
- Spring Boot는 Actuator와 Micrometer만으로 JVM, HTTP, Hikari 지표를 낸다. 앱 코드를 고칠 일이 없다.
- Promtail은 지원이 끝났다. Alloy가 Grafana의 후속 수집기다.
- 관리 화면을 인터넷에 열면 비밀번호 하나가 모든 로그를 지킨다. SSH 터널이면 SSH 키가 지킨다.
- 관리 포트를 떼 두면 Nginx 설정을 실수로 넓혀도 지표가 새지 않는다.
- 버린 선택지: Grafana를 Nginx 아래 `/grafana`로 연다. 편하지만 로그인 화면이 바깥에 드러난다.
- 버린 선택지: 카카오 클라이언트를 `ObservationRegistry`로 계측한다. 정확하지만 다른 세션이 고치는 앱 코드를 건드린다. 요청 수로 세도 한도를 보기에는 충분하다.

## 감수하는 것

- 모니터링이 같은 서버에 있어서 서버가 죽으면 그 사실을 알려 주지 못한다. 바깥에서 두드리는 무료 감시(UptimeRobot 등)는 사용자가 따로 붙인다.
- 경보(알림)는 아직 없다. Grafana를 열어야 본다. → [0044](0044-grafana-alerts-to-discord-webhook.md)에서 더했다.
- 실시간 서버는 지표를 내지 않는다. 로그와 Nginx 접속 기록으로 본다. `realtime/src`를 고치는 작업이 끝나면 연결 수, 문서 수, 저장 실패 지표를 더한다.
- 메모리를 약 1.4GB 더 쓴다(한도 기준).
- Alloy가 Docker 소켓을 읽기 전용으로 붙는다. 소켓은 읽기 전용이어도 Docker API 전체에 닿는다. 그래서 Alloy는 바깥으로 나가지 못하는 네트워크에만 둔다.
