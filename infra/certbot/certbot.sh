#!/bin/sh
# 인증서 컨테이너의 시작점. Compose가 entrypoint로 부른다.
#
# CERT_MODE=letsencrypt (서버)
#   처음: 임시 자체 서명 인증서를 넣어 Nginx를 띄운 뒤 Let's Encrypt에서 받는다(webroot 방식).
#   그 뒤: 12시간마다 갱신을 시도한다. 만료 30일 전부터 실제로 갱신된다.
# CERT_MODE=self-signed (로컬)
#   자체 서명 인증서를 만들어 같은 구성을 돌린다. 브라우저는 경고를 띄운다.
#
# 받은 인증서는 /certs에 복사한다. Nginx는 루트가 아닌 사용자(uid 101)라서
# /etc/letsencrypt의 개인 키(루트만 읽음)를 직접 읽지 못한다.
set -eu

DOMAIN=${DOMAIN:?DOMAIN을 .env에 넣는다}
CERT_MODE=${CERT_MODE:-letsencrypt}
CERTS=/certs
WEBROOT=/var/www/certbot
NGINX_UID=101
RENEW_INTERVAL=43200

log() { echo "[certbot] $*"; }

# $1 fullchain, $2 privkey를 Nginx가 읽는 자리에 바꿔 넣는다. fullchain을 마지막에 바꾼다(Nginx가 이 파일의 시각을 본다).
install_cert() {
  cp "$2" "$CERTS/privkey.pem.new"
  cp "$1" "$CERTS/fullchain.pem.new"
  chown "$NGINX_UID:$NGINX_UID" "$CERTS/privkey.pem.new" "$CERTS/fullchain.pem.new"
  chmod 600 "$CERTS/privkey.pem.new"
  chmod 644 "$CERTS/fullchain.pem.new"
  mv "$CERTS/privkey.pem.new" "$CERTS/privkey.pem"
  mv "$CERTS/fullchain.pem.new" "$CERTS/fullchain.pem"
}

# $1 유효 일수
make_self_signed() {
  tmp=$(mktemp -d)
  openssl req -x509 -nodes -newkey rsa:2048 -days "$1" \
    -subj "/CN=$DOMAIN" -addext "subjectAltName=DNS:$DOMAIN" \
    -keyout "$tmp/privkey.pem" -out "$tmp/fullchain.pem" 2>/dev/null
  install_cert "$tmp/fullchain.pem" "$tmp/privkey.pem"
  rm -rf "$tmp"
  echo "$DOMAIN" > "$CERTS/.self-signed"
  log "자체 서명 인증서를 만들었다 ($DOMAIN, ${1}일)"
}

issue() {
  set -- certonly --webroot -w "$WEBROOT" -d "$DOMAIN" --cert-name "$DOMAIN" \
    --email "${LETSENCRYPT_EMAIL:?LETSENCRYPT_EMAIL을 .env에 넣는다}" \
    --agree-tos --no-eff-email --non-interactive --keep-until-expiring
  if [ "${LETSENCRYPT_STAGING:-}" = "1" ]; then
    set -- "$@" --staging
  fi
  certbot "$@"
}

# 갱신에 성공하면 certbot이 이 스크립트를 이 인자로 다시 부른다(--deploy-hook).
if [ "${1:-}" = "install-renewed" ]; then
  install_cert "$RENEWED_LINEAGE/fullchain.pem" "$RENEWED_LINEAGE/privkey.pem"
  rm -f "$CERTS/.self-signed"
  log "갱신한 인증서를 넣었다"
  exit 0
fi

trap 'exit 0' TERM INT
mkdir -p "$CERTS" "$WEBROOT"

case "$CERT_MODE" in
self-signed)
  # 이름이 다르거나 30일 안에 만료되면 새로 만든다.
  if [ "$(cat "$CERTS/.self-signed" 2>/dev/null)" != "$DOMAIN" ] \
    || ! openssl x509 -checkend 2592000 -noout -in "$CERTS/fullchain.pem" >/dev/null 2>&1; then
    make_self_signed 365
  else
    log "자체 서명 인증서가 이미 있다 ($DOMAIN)"
  fi
  while :; do
    sleep "$RENEW_INTERVAL" &
    wait $!
  done
  ;;
letsencrypt)
  live=/etc/letsencrypt/live/$DOMAIN
  if [ -f "$live/fullchain.pem" ]; then
    install_cert "$live/fullchain.pem" "$live/privkey.pem"
    rm -f "$CERTS/.self-signed"
    log "받아 둔 인증서를 넣었다 ($DOMAIN)"
  else
    # Nginx가 HTTP 확인 요청을 받으려면 먼저 떠야 하고, 뜨려면 인증서 파일이 있어야 한다.
    [ -s "$CERTS/fullchain.pem" ] || make_self_signed 7
    sleep 10
    # 실패를 너무 자주 되풀이하면 Let's Encrypt가 한동안 막는다. 10분마다 다시 한다.
    until issue; do
      log "인증서를 받지 못했다. DNS가 이 서버를 가리키는지, 80번 포트가 열렸는지 본다. 10분 뒤 다시 한다."
      sleep 600 &
      wait $!
    done
    install_cert "$live/fullchain.pem" "$live/privkey.pem"
    rm -f "$CERTS/.self-signed"
    log "Let's Encrypt 인증서를 받았다 ($DOMAIN)"
  fi
  while :; do
    sleep "$RENEW_INTERVAL" &
    wait $!
    certbot renew --webroot -w "$WEBROOT" --non-interactive \
      --deploy-hook "sh /opt/tripcanvas/certbot.sh install-renewed" \
      || log "갱신을 시도하다 실패했다. 12시간 뒤 다시 한다."
  done
  ;;
*)
  log "CERT_MODE는 letsencrypt나 self-signed다: $CERT_MODE" >&2
  exit 1
  ;;
esac
