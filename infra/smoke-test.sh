#!/bin/sh
# 운영 구성을 띄운 뒤 바깥에서 두드려 본다. 저장소 루트에서 돌린다. CI(infra.yml)와 로컬에서 같이 쓴다.
#
#   sh infra/smoke-test.sh
#
# 띄우는 명령은 infra/README.md의 '운영 구성을 로컬에서 돌려 보기'에 있다. 값은 infra/local.env를 읽는다.
# 필요한 것: docker, curl, openssl.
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
trap 'rm -rf "$tmp"' EXIT
c() { curl -sk --max-time 10 "$@"; }

echo "== Nginx와 HTTPS"
code=$(c -o "$tmp/index.html" -w '%{http_code}' "$ORIGIN/")
check "화면을 HTTPS로 내준다 ($code)" '[ "$code" = 200 ] && grep -q "<div id=\"root\">" "$tmp/index.html"'
code=$(c -o /dev/null -w '%{http_code}' "$ORIGIN/trips/00000000-0000-0000-0000-000000000000")
check "한 페이지 앱의 경로도 index.html을 준다 ($code)" '[ "$code" = 200 ]'
loc=$(c -o /dev/null -w '%{redirect_url}' "http://localhost:$HTTP_PORT/some/path?x=1")
check "HTTP는 HTTPS로 보낸다 ($loc)" '[ "$loc" = "$ORIGIN/some/path?x=1" ]'
c -D "$tmp/h" -o /dev/null "$ORIGIN/"
check "보안 머리글을 붙인다" 'grep -qi "^x-content-type-options: nosniff" "$tmp/h"'
issuer=$(echo | openssl s_client -connect "${ORIGIN#https://}" -servername localhost 2>/dev/null | openssl x509 -noout -subject 2>/dev/null || true)
check "인증서를 내준다 ($issuer)" '[ -n "$issuer" ]'

echo "== API 서버"
code=$(c -D "$tmp/me" -o "$tmp/me.json" -w '%{http_code}' "$ORIGIN/api/me")
check "/api/me가 API 서버에 닿는다 (로그인 전 401, $code)" '[ "$code" = 401 ] && grep -q "\"code\"" "$tmp/me.json"'
check "XSRF-TOKEN 쿠키에 Secure가 붙는다(https로 알아본다)" 'grep -i "^set-cookie: XSRF-TOKEN" "$tmp/me" | grep -qi secure'
loc=$(c -o /dev/null -w '%{redirect_url}' "$ORIGIN/oauth2/authorization/kakao")
check "카카오 로그인 리다이렉트 주소가 공개 주소다" 'echo "$loc" | grep -qF "redirect_uri=$ORIGIN/login/oauth2/code/kakao&"'
c -o "$tmp/actuator" "$ORIGIN/actuator/prometheus"
check "/actuator는 바깥에서 닿지 않는다" '! grep -q "jvm_memory" "$tmp/actuator"'

echo "== 실시간 서버"
c --http1.1 -i -N --max-time 3 \
  -H "Connection: Upgrade" -H "Upgrade: websocket" -H "Sec-WebSocket-Version: 13" \
  -H "Sec-WebSocket-Key: dHJpcGNhbnZhcy1zbW9rZQ==" "$ORIGIN/realtime" > "$tmp/ws" 2>/dev/null || true
check "/realtime에서 WebSocket으로 바뀐다 (101)" 'head -n 1 "$tmp/ws" | grep -q " 101"'

echo "== 링크 미리보기의 내부망 차단 (Docker 안)"
b64url() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
trip=0194b3a0-0000-7000-8000-000000000001
now=$(date +%s)
header=$(printf '{"alg":"HS256","typ":"JWT"}' | b64url)
payload=$(printf '{"iss":"tripcanvas","sub":"0194b3a0-0000-7000-8000-000000000002","trip":"%s","role":"EDIT","iat":%s,"exp":%s}' "$trip" "$now" $((now + 600)) | b64url)
sig=$(printf '%s.%s' "$header" "$payload" | openssl dgst -sha256 -hmac "$JWT_SECRET" -binary | b64url)
links='http://postgres:5432/\nhttp://api:8081/actuator/prometheus\nhttp://prometheus:9090/\nhttp://realtime:1234/\nhttp://nginx:8080/\nhttp://172.17.0.1/\nhttp://169.254.169.254/latest/meta-data/'
c -o "$tmp/preview.json" -X POST "$ORIGIN/api/trips/$trip/candidates/preview" \
  -H "Authorization: Bearer $header.$payload.$sig" -H "Content-Type: application/json" \
  -d "{\"text\":\"$links\"}"
total=$(grep -o '"status":"[A-Z]*"' "$tmp/preview.json" | wc -l | tr -d ' ')
blocked=$(grep -o '"status":"BLOCKED"' "$tmp/preview.json" | wc -l | tr -d ' ')
check "컨테이너 이름과 내부 주소 7개를 모두 막는다 ($blocked/$total)" '[ "$total" = 7 ] && [ "$blocked" = 7 ]'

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

echo "== 백업"
# MSYS_NO_PATHCONV: Git Bash가 /opt/... 인자를 Windows 경로로 바꾸지 않게 한다. Linux에서는 아무 일도 하지 않는다.
out=$(MSYS_NO_PATHCONV=1 $COMPOSE exec -T backup sh /opt/tripcanvas/backup.sh now 2>&1 || true)
echo "$out" | sed 's/^/    /'
file=$(echo "$out" | sed -n 's/.*덤프를 떴다: \([^ ]*\).*/\1/p')
check "덤프를 뜬다" '[ -n "$file" ]'
if [ -n "$file" ]; then
  out=$(MSYS_NO_PATHCONV=1 $COMPOSE exec -T backup sh /opt/tripcanvas/restore.sh --check "$file" 2>&1 || true)
  echo "$out" | sed 's/^/    /'
  check "덤프를 임시 DB에 되살린다" 'echo "$out" | grep -q "확인용 DB에 되살렸다"'
fi

echo
if [ "$failures" -gt 0 ]; then
  echo "실패 $failures개"
  exit 1
fi
echo "모두 통과"
