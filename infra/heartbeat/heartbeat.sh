#!/bin/sh
# 앱이 정상일 때만 바깥 감시 서비스에 살아 있다고 알린다(결정 0054). 운영 Compose의 heartbeat 컨테이너가 돌린다.
# 서버가 통째로 멈추면 이 알림도 끊기고, 감시 서비스가 사람에게 알린다.
#
#   sh heartbeat.sh        1분마다 본다. HEARTBEAT_URL이 비면 아무것도 하지 않고 떠 있기만 한다.
#   sh heartbeat.sh now    지금 한 번 본다. 알리지 못하면 실패로 끝난다.
#
# 주소를 아는 사람은 대신 알릴 수 있다. 그래서 로그에 주소를 적지 않는다.
set -eu

INTERVAL_SECONDS=60

log() { echo "[heartbeat] $*"; }
get() { curl -fsS --max-time 10 "$@" 2> /dev/null; }

# 사용자가 여는 주소로 화면을 받는다. DNS를 거치지 않고 Nginx에 바로 붙는다.
# 로컬만 자체 서명이다. 서버에서는 인증서가 틀리면 브라우저도 열지 못하므로 정상이 아니다.
screen() {
  if [ "${CERT_MODE:-letsencrypt}" = self-signed ]; then set -- --insecure; else set --; fi
  get "$@" --connect-to "::nginx:8443" -o /dev/null "$PUBLIC_ORIGIN/"
}

# 정상이 아닌 것의 이름을 적는다. 모두 정상이면 아무것도 적지 않는다.
broken() {
  screen || echo "nginx"
  # API 서버의 상태에는 DB 연결도 들어 있다.
  get http://api:8081/actuator/health | grep -q '"status":"UP"' || echo "api"
  get -o /dev/null http://realtime:1234/ || echo "realtime"
}

# 결과를 한 줄로 적는다. 알렸으면 '알렸다'다.
beat() {
  down=$(broken | tr '\n' ' ')
  if [ -n "$down" ]; then
    echo "정상이 아니라서 알리지 않는다: ${down% }"
  elif get --retry 2 -o /dev/null "$HEARTBEAT_URL"; then
    echo "알렸다"
  else
    echo "앱은 정상인데 감시 서비스에 닿지 못했다"
  fi
}

if [ -z "${HEARTBEAT_URL:-}" ]; then
  log "HEARTBEAT_URL이 비어 있어 바깥에 알리지 않는다"
  [ "${1:-loop}" = loop ] || exit 1
  exec sleep infinity
fi

case "${1:-loop}" in
now)
  result=$(beat)
  log "$result"
  [ "$result" = "알렸다" ]
  ;;
loop)
  # 결과가 바뀔 때만 로그를 남긴다.
  last=""
  while :; do
    result=$(beat)
    if [ "$result" != "$last" ]; then log "$result"; fi
    last=$result
    sleep "$INTERVAL_SECONDS"
  done
  ;;
*)
  echo "쓰는 법: sh heartbeat.sh [now]" >&2
  exit 2
  ;;
esac
