#!/bin/sh
# Nginx 컨테이너의 시작점. Compose가 entrypoint로 부른다.
# 1. certbot 컨테이너가 인증서를 넣을 때까지 기다린다.
# 2. 설정 템플릿에 넣을 값을 정한다.
# 3. 인증서 파일이 바뀌면 설정을 다시 읽는 감시를 띄운다.
# 4. nginx 이미지의 원래 시작점으로 넘긴다(템플릿 치환 후 nginx 실행).
set -eu

CERT=/certs/fullchain.pem
KEY=/certs/privkey.pem

waited=0
until [ -s "$CERT" ] && [ -s "$KEY" ]; do
  if [ "$waited" -ge 120 ]; then
    echo "[nginx] 2분이 지나도 인증서가 없다. certbot 컨테이너 로그를 본다." >&2
    exit 1
  fi
  [ "$waited" -eq 0 ] && echo "[nginx] 인증서를 기다린다: $CERT"
  sleep 1
  waited=$((waited + 1))
done

if [ "${CERT_MODE:-letsencrypt}" = "letsencrypt" ]; then
  export HSTS_VALUE="max-age=31536000"
else
  export HSTS_VALUE=""
fi
# 15-local-resolvers.envsh가 /etc/resolv.conf의 Docker DNS를 NGINX_LOCAL_RESOLVERS로 내보낸다.
export NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1

# certbot이 인증서를 새로 받거나 갱신하면 1분 안에 설정을 다시 읽는다.
(
  last=$(stat -c %Y "$CERT")
  while sleep 60; do
    now=$(stat -c %Y "$CERT" 2>/dev/null || echo "$last")
    if [ "$now" != "$last" ]; then
      last=$now
      echo "[nginx] 인증서가 바뀌어 설정을 다시 읽는다"
      nginx -s reload || echo "[nginx] 다시 읽기에 실패했다" >&2
    fi
  done
) &

exec /docker-entrypoint.sh nginx -g "daemon off;"
