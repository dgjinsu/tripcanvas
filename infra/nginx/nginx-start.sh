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

# 화면이 불러올 수 있는 주소(CSP, 결정 0054). 새 바깥 주소를 부르는 기능을 만들면 여기에 더한다.
# 주소에 https를 적지 않는다. 화면이 https면 https만, 개발 주소(http)면 둘 다 된다.
csp="default-src 'self'"
# 카카오 지도 SDK. dapi가 첫 스크립트를, t1이 나머지를 준다.
# SDK는 뜰 때 옛 IE인지 보려고 eval을 한 번 부른다. 막혀도 지도는 뜨므로 'unsafe-eval'을 넣지 않는다.
# 그래서 report일 때는 지도를 열 때마다 콘솔에 eval 위반이 하나 남는다.
csp="$csp; script-src 'self' dapi.kakao.com t1.kakaocdn.net"
# 카카오 지도와 편집기(BlockNote)가 style 속성과 <style>을 만들어 넣어서 'unsafe-inline'이 있어야 한다.
csp="$csp; style-src 'self' 'unsafe-inline' fonts.googleapis.com"
csp="$csp; font-src 'self' data: fonts.gstatic.com"
# 붙여넣은 링크의 대표 사진은 어느 사이트에서든 온다. blob은 올린 사진, data는 아이콘이다.
csp="$csp; img-src * data: blob:"
# 실시간 연결. 옛 Safari는 'self'에 wss를 넣어 주지 않아 따로 적는다.
# 글꼴 주소는 서비스 워커가 글꼴을 받아 둘 때 fetch로 부른다(결정 0077). 서비스 워커의 요청은 connect-src를 따른다.
# 해외 여행의 지도(MapLibre)는 OpenFreeMap에서 스타일, 타일, 글자 모양, 아이콘을 fetch로 받는다(결정 0087).
# 카카오톡 공유는 휴대폰에서 보내기 전에 kapi에 메시지를 확인받는다(결정 0107).
csp="$csp; connect-src 'self' wss://${PUBLIC_ORIGIN#https://} fonts.googleapis.com fonts.gstatic.com tiles.openfreemap.org kapi.kakao.com"
# 서비스 워커는 우리 주소의 /sw.js 하나다(결정 0077). MapLibre의 워커도 우리 주소에서 내준다(결정 0087).
csp="$csp; worker-src 'self'"
# 카카오톡 공유는 데스크톱에서 공유 창을 열고 그 창으로 sharer에 폼을 보낸다(결정 0107).
csp="$csp; object-src 'none'; base-uri 'none'; form-action 'self' sharer.kakao.com"

# 값이 빈 머리글은 Nginx가 보내지 않는다. 그래서 둘 중 하나만 나간다.
export CSP_ENFORCE="" CSP_REPORT=""
case "${CSP_MODE:-report}" in
  enforce) CSP_ENFORCE=$csp ;;
  report) CSP_REPORT=$csp ;;
  *)
    echo "[nginx] CSP_MODE는 report나 enforce다. 지금 값 '$CSP_MODE'를 report로 본다." >&2
    CSP_REPORT=$csp
    ;;
esac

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
