#!/bin/sh
# 운영 구성을 띄운 뒤 바깥에서 두드려 본다. 저장소 루트에서 돌린다. CI(infra.yml)와 로컬에서 같이 쓴다.
#
#   sh infra/smoke-test.sh
#
# 띄우는 명령은 infra/README.md의 '운영 구성을 로컬에서 돌려 보기'에 있다. 값은 infra/local.env를 읽는다.
# 필요한 것: docker, curl, openssl, cmp.
# 검사 조건은 작은따옴표 글로 넘겨 eval로 푼다. 그래서 변수가 늦게 풀리는 것이 맞다.
# shellcheck disable=SC2016,SC2034
set -eu

ENV_FILE=${ENV_FILE:-infra/local.env}
COMPOSE=${COMPOSE:-docker compose -p tripcanvas-local --env-file $ENV_FILE -f infra/compose.prod.yml -f infra/compose.local.yml}

val() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1; }
ORIGIN=$(val PUBLIC_ORIGIN)
HTTP_PORT=$(val HTTP_PORT)
GRAFANA="http://127.0.0.1:$(val GRAFANA_PORT)"
GRAFANA_AUTH="admin:$(val GRAFANA_ADMIN_PASSWORD)"
JWT_SECRET=$(val JWT_SECRET)

failures=0
pass() { echo "  통과  $1"; }
fail() { echo "  실패  $1"; failures=$((failures + 1)); }
check() { # $1 설명, $2 조건(셸 식)
  if eval "$2"; then pass "$1"; else fail "$1"; fi
}
# $1 설명, $2 시도 횟수(2초 간격), $3 조건
eventually() {
  n=0
  until eval "$3"; do
    n=$((n + 1))
    if [ "$n" -ge "$2" ]; then fail "$1"; return 0; fi
    sleep 2
  done
  pass "$1"
}

tmp=$(mktemp -d)
# deploy.sh를 시험할 때 잠깐 두는 파일. 중간에 멈춰도 저장소에 남기지 않는다.
config_marker=infra/prometheus/smoke-marker
trap 'rm -rf "$tmp" "$config_marker"' EXIT
c() { curl -sk --max-time 10 "$@"; }

echo "== Nginx와 HTTPS"
code=$(c -o "$tmp/index.html" -w '%{http_code}' "$ORIGIN/")
check "화면을 HTTPS로 내준다 ($code)" '[ "$code" = 200 ] && grep -q "<div id=\"root\">" "$tmp/index.html"'
code=$(c -o /dev/null -w '%{http_code}' "$ORIGIN/trips/00000000-0000-0000-0000-000000000000")
check "한 페이지 앱의 경로도 index.html을 준다 ($code)" '[ "$code" = 200 ]'
loc=$(c -o /dev/null -w '%{redirect_url}' "http://localhost:$HTTP_PORT/some/path?x=1")
check "HTTP는 HTTPS로 보낸다 ($loc)" '[ "$loc" = "$ORIGIN/some/path?x=1" ]'
c -D "$tmp/h" -o /dev/null "$ORIGIN/"
check "보안 머리글을 붙이고 다른 사이트의 틀 안에 들어가지 않는다" 'grep -qi "^x-content-type-options: nosniff" "$tmp/h" && grep -qi "^content-security-policy: frame-ancestors .none." "$tmp/h"'
csp_rules="script-src 'self' dapi.kakao.com t1.kakaocdn.net;"
check "스크립트 CSP는 처음에 콘솔에 적기만 한다(결정 0054)" 'grep -i "^content-security-policy-report-only: " "$tmp/h" | grep -qF "$csp_rules" && ! grep -i "^content-security-policy: " "$tmp/h" | grep -q "script-src"'
check "실시간 연결, 서비스 워커가 받는 글꼴 주소, 해외 지도 주소, 카카오톡 공유 확인 주소가 CSP에 들어 있다" 'grep -i "^content-security-policy-report-only: " "$tmp/h" | grep -qF "connect-src '"'self'"' wss://${ORIGIN#https://} fonts.googleapis.com fonts.gstatic.com tiles.openfreemap.org kapi.kakao.com;"'
check "카카오톡 공유 창으로 보내는 폼이 CSP에 들어 있다(결정 0107)" 'grep -i "^content-security-policy-report-only: " "$tmp/h" | grep -qF "form-action '"'self'"' sharer.kakao.com"'
check "서비스 워커는 우리 주소의 것만 받는다(결정 0077)" 'grep -i "^content-security-policy-report-only: " "$tmp/h" | grep -qF "worker-src '"'self'"';"'
CSP_MODE=enforce $COMPOSE up -d --no-deps --wait nginx > /dev/null 2>&1 || true
c -D "$tmp/h" -o /dev/null "$ORIGIN/" || true
check "CSP_MODE=enforce면 막는 CSP로 바뀌고 frame-ancestors도 남는다" 'grep -i "^content-security-policy: " "$tmp/h" | grep -qF "$csp_rules" && grep -qi "^content-security-policy: frame-ancestors .none." "$tmp/h" && ! grep -qi "^content-security-policy-report-only:" "$tmp/h"'
$COMPOSE up -d --no-deps --wait nginx > /dev/null 2>&1 || true
type=$(c -o "$tmp/manifest" -w '%{http_code} %{content_type}' "$ORIGIN/manifest.webmanifest")
check "매니페스트를 알맞은 종류로 내준다 ($type)" '[ "$type" = "200 application/manifest+json" ] && grep -q "\"share_target\"" "$tmp/manifest"'
c -D "$tmp/sw" -o "$tmp/sw.js" "$ORIGIN/sw.js"
check "서비스 워커를 캐시하지 않고 내준다(결정 0077)" 'grep -qi "^cache-control: no-cache" "$tmp/sw" && grep -qi "^content-type: .*javascript" "$tmp/sw" && grep -q "tripcanvas-shell-" "$tmp/sw.js"'
marker=smoke-share-$(date +%s)
code=$(c -D "$tmp/h" -o "$tmp/share.html" -w '%{http_code}' "$ORIGIN/share?text=$marker")
check "공유받기 경로가 화면을 주고 Referer에 주소를 싣지 않게 한다 ($code)" '[ "$code" = 200 ] && grep -q "<div id=\"root\">" "$tmp/share.html" && grep -qi "^referrer-policy: strict-origin.\{0,1\}$" "$tmp/h"'
c -o /dev/null "http://localhost:$HTTP_PORT/share?text=$marker"
code=$(c -D "$tmp/h" -o "$tmp/recap.html" -w '%{http_code}' "$ORIGIN/recap/code-$marker")
check "여행 기록 경로가 화면을 주고 검색 엔진과 Referer를 막는다(결정 0082, $code)" '[ "$code" = 200 ] && grep -q "<div id=\"root\">" "$tmp/recap.html" && grep -qi "^referrer-policy: strict-origin.\{0,1\}$" "$tmp/h" && grep -qi "^x-robots-tag: noindex" "$tmp/h"'
# 다른 주소는 남는지도 본다. 로그를 못 읽어서 통과하는 일을 막는다.
c -o /dev/null "$ORIGIN/?plain=$marker"
# 초대 코드와 API 주소의 ? 뒤는 가린다(결정 0051). HTTP로 온 것도, 초대 화면이 보낸 Referer도 같다.
for url in "$ORIGIN/api/invites/code-$marker" "$ORIGIN/join/code-$marker?x=1" "http://localhost:$HTTP_PORT/join/code-$marker" \
  "$ORIGIN/api/places/search?query=code-$marker" "$ORIGIN/login/oauth2/code/kakao?code=code-$marker&state=1" \
  "$ORIGIN/recap/code-$marker" "$ORIGIN/api/recaps/code-$marker/photos/x"; do
  c -o /dev/null -e "$ORIGIN/join/code-$marker" "$url"
done
c -o /dev/null -e "$ORIGIN/recap/code-$marker" "$ORIGIN/?from=recap"
sleep 1
$COMPOSE logs nginx > "$tmp/nginx.log" 2>/dev/null || true
check "공유받은 글이 접근 로그에 남지 않는다" 'grep -q "plain=$marker" "$tmp/nginx.log" && ! grep -q "text=$marker" "$tmp/nginx.log"'
check "초대 코드, 기록 토큰, 검색어, 로그인 코드가 로그에 남지 않는다" 'grep -q "/api/invites/\*\*\*" "$tmp/nginx.log" && grep -q "/api/recaps/\*\*\*/photos/x" "$tmp/nginx.log" && ! grep -q "code-$marker" "$tmp/nginx.log"'
issuer=$(echo | openssl s_client -connect "${ORIGIN#https://}" -servername localhost 2>/dev/null | openssl x509 -noout -subject 2>/dev/null || true)
check "인증서를 내준다 ($issuer)" '[ -n "$issuer" ]'

echo "== API 서버"
code=$(c -D "$tmp/me" -o "$tmp/me.json" -w '%{http_code}' "$ORIGIN/api/me")
check "/api/me가 API 서버에 닿는다 (로그인 전 401, $code)" '[ "$code" = 401 ] && grep -q "\"code\"" "$tmp/me.json"'
check "API 응답에 보안 머리글이 한 번만 붙는다" '[ "$(grep -ci "^x-content-type-options:" "$tmp/me")" = 1 ] && [ "$(grep -ci "^x-frame-options:" "$tmp/me")" = 1 ]'
check "XSRF-TOKEN 쿠키에 Secure가 붙는다(https로 알아본다)" 'grep -i "^set-cookie: XSRF-TOKEN" "$tmp/me" | grep -qi secure'
loc=$(c -o /dev/null -w '%{redirect_url}' "$ORIGIN/oauth2/authorization/kakao")
check "카카오 로그인 리다이렉트 주소가 공개 주소다" 'echo "$loc" | grep -qF "redirect_uri=$ORIGIN/login/oauth2/code/kakao&"'
c -o "$tmp/actuator" "$ORIGIN/actuator/prometheus"
check "/actuator는 바깥에서 닿지 않는다" '! grep -q "jvm_memory" "$tmp/actuator"'
# 주소를 꾸민 머리글로 호출 제한을 피하지 못한다(결정 0045). 한 주소는 초대 확인을 한꺼번에 120번까지 부른다.
code=$(c -o /dev/null -w '%{http_code}\n' -H "X-Forwarded-For: 198.51.100.1" -H "Forwarded: for=198.51.100.1" \
  "$ORIGIN/api/invites/smoke?n=[1-200]" | sort | uniq -c | tr -s ' \n' ' ')
check "초대 확인을 200번 부르면 막힌다 ($code)" 'echo "$code" | grep -q " 404" && echo "$code" | grep -q " 429"'
code=$(c -D "$tmp/limited" -o /dev/null -w '%{http_code}' -H "X-Forwarded-For: 198.51.100.2" \
  -H "X-Real-IP: 198.51.100.2" -H "Forwarded: for=198.51.100.2" "$ORIGIN/api/invites/smoke")
check "머리글로 주소를 바꿔 적어도 막힌다 ($code)" '[ "$code" = 429 ] && grep -qi "^retry-after: [0-9]" "$tmp/limited"'

echo "== 실시간 서버"
c --http1.1 -i -N --max-time 3 \
  -H "Connection: Upgrade" -H "Upgrade: websocket" -H "Sec-WebSocket-Version: 13" \
  -H "Sec-WebSocket-Key: dHJpcGNhbnZhcy1zbW9rZQ==" "$ORIGIN/realtime" > "$tmp/ws" 2>/dev/null || true
check "/realtime에서 WebSocket으로 바뀐다 (101)" 'head -n 1 "$tmp/ws" | grep -q " 101"'
ws() { # $1 Origin
  c --http1.1 -o /dev/null -w '%{http_code}' -N --max-time 3 -H "Origin: $1" \
    -H "Connection: Upgrade" -H "Upgrade: websocket" -H "Sec-WebSocket-Version: 13" \
    -H "Sec-WebSocket-Key: dHJpcGNhbnZhcy1zbW9rZQ==" "$ORIGIN/realtime" || true
}
check "다른 사이트의 화면은 실시간 서버에 붙지 못한다(결정 0051)" '[ "$(ws "$ORIGIN")" = 101 ] && [ "$(ws https://evil.example)" = 403 ]'

echo "== 링크 미리보기의 내부망 차단 (Docker 안)"
b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
trip=0194b3a0-0000-7000-8000-000000000001
now=$(date +%s)
header=$(printf '{"alg":"HS256","typ":"JWT"}' | b64url)
participant=0194b3a0-0000-7000-8000-000000000002
payload=$(printf '{"iss":"tripcanvas","sub":"%s","trip":"%s","role":"EDIT","iat":%s,"exp":%s}' "$participant" "$trip" "$now" $((now + 600)) | b64url)
sig=$(printf '%s.%s' "$header" "$payload" | openssl dgst -sha256 -hmac "$JWT_SECRET" -binary | b64url)
# 토큰의 참여자가 DB에 있어야 API가 받는다(결정 0036). 여행과 참여자 행을 바로 넣는다.
pg_user=$(val POSTGRES_USER)
pg_db=$(val POSTGRES_DB)
sql() { $COMPOSE exec -T postgres psql -q -At -v ON_ERROR_STOP=1 -U "${pg_user:-tripcanvas}" -d "${pg_db:-tripcanvas}" -c "$1"; }
sql \
  "insert into trip (id, title, start_date, end_date, region) values ('$trip', '스모크', '2027-01-01', '2027-01-02', '부산') on conflict do nothing;
   insert into participant (id, trip_id, nickname, color) values ('$participant', '$trip', '스모크', '#2563EB') on conflict do nothing;" > /dev/null
links='http://postgres:5432/\nhttp://api:8081/actuator/prometheus\nhttp://prometheus:9090/\nhttp://realtime:1234/\nhttp://nginx:8080/\nhttp://172.17.0.1/\nhttp://169.254.169.254/latest/meta-data/'
c -o "$tmp/preview.json" -X POST "$ORIGIN/api/trips/$trip/candidates/preview" \
  -H "Authorization: Bearer $header.$payload.$sig" -H "Content-Type: application/json" \
  -d "{\"text\":\"$links\"}"
total=$(grep -o '"status":"[A-Z]*"' "$tmp/preview.json" | wc -l | tr -d ' ')
blocked=$(grep -o '"status":"BLOCKED"' "$tmp/preview.json" | wc -l | tr -d ' ')
check "컨테이너 이름과 내부 주소 7개를 모두 막는다 ($blocked/$total)" '[ "$total" = 7 ] && [ "$blocked" = 7 ]'

echo "== 사진 올리기 (Nginx → API → RustFS)"
# 기본 body 상한(1MB)보다 큰 2MB JPEG. 서버는 앞 바이트로 형식을 본다.
{ printf '\377\330\377\340'; head -c 2097148 /dev/urandom; } > "$tmp/photo.jpg"
code=$(c -o "$tmp/photo.json" -w '%{http_code}' -X POST "$ORIGIN/api/trips/$trip/photos" \
  -H "Authorization: Bearer $header.$payload.$sig" -H "Content-Type: image/jpeg" --data-binary "@$tmp/photo.jpg")
check "2MB 사진을 올린다 ($code)" '[ "$code" = 201 ]'
url=$(sed -n 's/.*"url":"\([^"]*\)".*/\1/p' "$tmp/photo.json")
code=$(c -o "$tmp/photo.back" -w '%{http_code}' -H "Authorization: Bearer $header.$payload.$sig" "$ORIGIN$url")
check "올린 사진을 그대로 받는다 ($code)" '[ "$code" = 200 ] && cmp -s "$tmp/photo.jpg" "$tmp/photo.back"'
code=$(c -o /dev/null -w '%{http_code}' "$ORIGIN$url")
check "토큰 없이는 사진을 받지 못한다 ($code)" '[ "$code" = 401 ]'

echo "== 배포 (deploy.sh가 설정이 바뀐 모니터링만 새로 만든다)"
# 서버처럼 infra/에서 돌린다. 이미지는 이미 받아 둔 것을 쓴다.
deploy() {
  COMPOSE_PROJECT_NAME=tripcanvas-local COMPOSE_ENV_FILES=local.env COMPOSE_PATH_SEPARATOR=: \
    COMPOSE_FILE=compose.prod.yml:compose.local.yml sh infra/deploy.sh > "$tmp/deploy" 2>&1 || tail -n 20 "$tmp/deploy"
}
# 서비스 이름과 컨테이너 id. 새로 만들면 id가 바뀐다.
containers() { $COMPOSE ps -a --no-trunc --format '{{.Service}} {{.ID}}' | tr -d '\r' | sort > "$1"; }
changed() { comm -13 "$1" "$2" | cut -d ' ' -f 1 | tr '\n' ' '; }
deploy
containers "$tmp/c1"
deploy
containers "$tmp/c2"
echo "deploy.sh 시험" > "$config_marker"
deploy
containers "$tmp/c3"
rm -f "$config_marker"
same=$(changed "$tmp/c1" "$tmp/c2")
check "바뀐 설정이 없으면 아무것도 새로 만들지 않는다 (${same:-없음})" 'grep -q "끝났다" "$tmp/deploy" && [ -s "$tmp/c1" ] && [ -z "$same" ]'
only=$(changed "$tmp/c2" "$tmp/c3")
check "Prometheus 설정이 바뀌면 Prometheus만 새로 만든다 ($only)" '[ "$only" = "prometheus " ]'

echo "== 바깥 감시 (가짜 주소로 알린다)"
beat() { MSYS_NO_PATHCONV=1 $COMPOSE exec -T "$@" heartbeat sh /opt/tripcanvas/heartbeat.sh now 2>&1; }
eventually "앱이 정상이면 1분마다 스스로 알린다" 45 '$COMPOSE logs heartbeat-sink 2>/dev/null | grep -q "GET /ping/local-only"'
out=$(beat) || true
check "지금 한 번 알린다 ($out)" 'echo "$out" | grep -q "알렸다$"'
out=$(beat -e HEARTBEAT_URL=) && code=0 || code=$?
check "주소가 비면 알리지 않는다 ($out)" '[ "$code" != 0 ] && echo "$out" | grep -q "비어 있어"'

echo "== 모니터링 (Grafana를 거쳐 묻는다)"
g() { curl -s --max-time 10 -u "$GRAFANA_AUTH" -G "$@"; }
eventually "Grafana가 뜬다" 30 'g "$GRAFANA/api/health" | grep -q "\"database\": *\"ok\""'
eventually "Prometheus가 API 서버 지표를 긁는다" 45 \
  'g "$GRAFANA/api/datasources/proxy/uid/prometheus/api/v1/query" --data-urlencode "query=up{job=\"api\"}" | grep -q "\"1\"\]"'
eventually "Prometheus가 DB 지표를 긁는다" 30 \
  'g "$GRAFANA/api/datasources/proxy/uid/prometheus/api/v1/query" --data-urlencode "query=pg_up" | grep -q "\"1\"\]"'
eventually "Loki에 API 서버 로그가 쌓인다" 45 \
  'g "$GRAFANA/api/datasources/proxy/uid/loki/loki/api/v1/query_range" --data-urlencode "query={service=\"api\"}" --data-urlencode "limit=1" | grep -q "\"values\":\[\["'
check "대시보드가 올라가 있다" 'g "$GRAFANA/api/dashboards/uid/tripcanvas" | grep -q "트립캔버스 운영"'
eventually "Nginx, 실시간 서버, Loki를 두드려 본 결과가 쌓인다" 45 \
  'g "$GRAFANA/api/datasources/proxy/uid/prometheus/api/v1/query" --data-urlencode "query=sum(probe_success)" | grep -q "\"3\"\]"'
eventually "서버 디스크를 잰다" 45 \
  'g "$GRAFANA/api/datasources/proxy/uid/prometheus/api/v1/query" --data-urlencode "query=node_filesystem_avail_bytes{mountpoint=~\".*alloy/data\"}" | grep -q "\"value\":\["'
rules=$(g "$GRAFANA/api/v1/provisioning/alert-rules" | grep -o '"provenance":"file"' | wc -l | tr -d ' ')
check "경보 규칙이 올라가 있다 ($rules개)" '[ "$rules" = 8 ]'

echo "== 백업"
# MSYS_NO_PATHCONV: Git Bash가 /opt/... 인자를 Windows 경로로 바꾸지 않게 한다. Linux에서는 아무 일도 하지 않는다.
out=$(MSYS_NO_PATHCONV=1 $COMPOSE exec -T backup sh /opt/tripcanvas/backup.sh now 2>&1 || true)
echo "$out" | sed 's/^/    /'
file=$(echo "$out" | sed -n 's/.*덤프를 떴다: \([^ ]*\).*/\1/p')
check "덤프를 뜬다" '[ -n "$file" ]'
if [ -n "$file" ]; then
  # 덤프를 뜬 뒤 새 마이그레이션이 돈 것처럼 trip을 참조하는 표를 만든다(결정 0043).
  sql "set client_min_messages = warning;
       drop table if exists smoke_later;
       create table smoke_later (trip_id uuid primary key references trip (id));
       insert into smoke_later values ('$trip');
       update trip set title = '덤프 뒤에 바꿈' where id = '$trip';"
  out=$(MSYS_NO_PATHCONV=1 $COMPOSE exec -T backup sh /opt/tripcanvas/restore.sh --check "$file" 2>&1 || true)
  echo "$out" | sed 's/^/    /'
  check "덤프를 임시 DB에 되살린다" 'echo "$out" | grep -q "확인용 DB에 되살렸다"'
  check "되살리면 사라지는 표를 미리 알린다" 'echo "$out" | grep -q "사라지는 표: smoke_later$"'

  echo "== 되살리기 (운영 DB를 덤프의 내용으로 바꾼다)"
  $COMPOSE stop api realtime > /dev/null 2>&1
  pings() { $COMPOSE logs heartbeat-sink 2>/dev/null | grep -c "GET /ping" || true; }
  before=$(pings)
  out=$(beat) || true
  check "API와 실시간 서버가 멈추면 바깥에 알리지 않는다 ($out)" 'echo "$out" | grep -q "알리지 않는다: api realtime$" && [ "$(pings)" = "$before" ]'
  out=$(MSYS_NO_PATHCONV=1 $COMPOSE exec -T backup sh /opt/tripcanvas/restore.sh "$file" 2>&1 || true)
  echo "$out" | sed 's/^/    /'
  check "운영 DB를 되살린다" 'echo "$out" | grep -q "끝났다"'
  left=$(sql "select title, to_regclass('smoke_later') is null from trip where id = '$trip'" | tr -d '\r')
  check "덤프 시점의 내용만 남는다 ($left)" '[ "$left" = "스모크|t" ]'
  $COMPOSE up -d --wait api realtime > /dev/null 2>&1 || true
  eventually "되살린 DB로 API 서버가 뜬다" 15 \
    '[ "$(c -o /dev/null -w "%{http_code}" -H "Authorization: Bearer $header.$payload.$sig" "$ORIGIN$url")" = 200 ]'

  echo "== 사진 백업 (photo-backup이 받아 새 저장소에 되살린다)"
  photos() { MSYS_NO_PATHCONV=1 $COMPOSE exec -T photo-backup sh /opt/tripcanvas/photos.sh "$@" 2>&1; }
  out=$(photos now; photos check "$file") || true
  echo "$out" | sed 's/^/    /'
  check "덤프의 사진이 백업에 모두 있다" 'echo "$out" | grep -q "사진이 백업에 모두 있다"'
  copies=$(MSYS_NO_PATHCONV=1 $COMPOSE exec -T photo-backup sh -c "cat /backups/photos/files/trips/$trip/*.jpg | wc -c" | tr -d ' \r')
  check "백업에 올린 사진이 들어 있다 ($copies바이트)" '[ "${copies:-0}" -ge 2097152 ]'

  # 서버의 배포 사용자처럼 컨테이너 밖에서 읽는다. Windows와 macOS의 Docker Desktop은 권한을 흉내만 내므로 Linux에서만 뜻이 있다.
  backups=$(val BACKUP_DIR)
  case "$backups" in /*) ;; *) backups=infra/$backups ;; esac
  check "덤프와 사진을 서버의 배포 사용자가 읽는다" '[ -f "$backups/$file" ] && find "$backups" -type f -exec cat {} + > /dev/null'
  if [ "$(uname -s)" = Linux ]; then
    check "백업 폴더를 다른 사용자가 열지 못한다" '! $COMPOSE exec -T -u nobody backup ls /backups > /dev/null 2>&1'
  fi

  if echo "$out" | grep -q "사진이 백업에 모두 있다"; then
    # 사진 저장소의 볼륨을 지우고 새로 띄운다. 이름을 박아 두어 로컬 구성의 볼륨만 지운다.
    $COMPOSE rm -sf rustfs > /dev/null 2>&1
    docker volume rm tripcanvas-local_rustfs-data > /dev/null
    $COMPOSE up -d --wait rustfs > /dev/null 2>&1
    code=$(c -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $header.$payload.$sig" "$ORIGIN$url")
    check "새 저장소에는 사진이 없다 ($code)" '[ "$code" = 404 ]'
    out=$(photos restore "$file") || true
    echo "$out" | sed 's/^/    /'
    code=$(c -o "$tmp/photo.restored" -w '%{http_code}' -H "Authorization: Bearer $header.$payload.$sig" "$ORIGIN$url")
    check "되살린 사진을 그대로 받는다 ($code)" '[ "$code" = 200 ] && cmp -s "$tmp/photo.jpg" "$tmp/photo.restored"'
  fi
fi

echo
if [ "$failures" -gt 0 ]; then
  echo "실패 $failures개"
  exit 1
fi
echo "모두 통과"
