#!/bin/sh
# 서버에서 새 이미지로 바꾼다. GitHub Actions(deploy.yml)가 SSH로 부른다. 손으로 돌려도 된다.
#
#   sh deploy.sh            latest 태그로 띄운다
#   sh deploy.sh {커밋 SHA}  그 커밋의 이미지로 띄운다. 되돌릴 때 쓴다
#
# 이 파일 옆에 compose.prod.yml과 .env가 있어야 한다.
set -eu
cd "$(dirname "$0")"

export IMAGE_TAG="${1:-latest}"
# smoke-test.sh가 시험할 때만 다른 파일을 준다. 그때는 이미지를 받지도 지우지도 않고 배포 기록도 남기지 않는다.
export COMPOSE_FILE="${COMPOSE_FILE:-compose.prod.yml}"
testing=$([ "$COMPOSE_FILE" = compose.prod.yml ] && echo no || echo yes)

# 모니터링 설정 폴더의 해시를 컨테이너 라벨로 넘긴다. 파일 이름이나 내용이 바뀐 것만 Compose가 새로 만든다(결정 0054).
config_hash() { find "$1" -type f | LC_ALL=C sort | while read -r file; do sha256sum "$file"; done | sha256sum | cut -c 1-16; }
PROMETHEUS_CONFIG=$(config_hash prometheus)
LOKI_CONFIG=$(config_hash loki)
ALLOY_CONFIG=$(config_hash alloy)
GRAFANA_CONFIG=$(config_hash grafana)
HEARTBEAT_CONFIG=$(config_hash heartbeat)
export PROMETHEUS_CONFIG LOKI_CONFIG ALLOY_CONFIG GRAFANA_CONFIG HEARTBEAT_CONFIG

echo "[deploy] 이미지 태그: $IMAGE_TAG"
[ "$testing" = yes ] || docker compose pull --quiet
# 헬스 체크가 통과할 때까지 기다린다. 실패하면 0이 아닌 값으로 끝나 Actions가 실패로 표시한다.
docker compose up -d --remove-orphans --wait --wait-timeout 300
if [ "$testing" = no ]; then
  echo "$IMAGE_TAG" > .deployed-tag
  docker image prune -f > /dev/null
fi
docker compose ps --format 'table {{.Service}}\t{{.Status}}'
echo "[deploy] 끝났다"
