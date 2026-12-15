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
compose() { docker compose -f compose.prod.yml "$@"; }

echo "[deploy] 이미지 태그: $IMAGE_TAG"
compose pull --quiet
# 헬스 체크가 통과할 때까지 기다린다. 실패하면 0이 아닌 값으로 끝나 Actions가 실패로 표시한다.
compose up -d --remove-orphans --wait --wait-timeout 300
echo "$IMAGE_TAG" > .deployed-tag
docker image prune -f > /dev/null
compose ps --format 'table {{.Service}}\t{{.Status}}'
echo "[deploy] 끝났다"
