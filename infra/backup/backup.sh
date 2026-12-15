#!/bin/sh
# PostgreSQL 백업. 운영 Compose의 backup 컨테이너가 돌린다.
#
#   sh backup.sh          매일 BACKUP_TIME(서버 시각, TZ)에 덤프를 뜬다. 컨테이너의 기본 명령이다.
#   sh backup.sh now      지금 한 번 뜬다.
#
# 덤프는 pg_dump 사용자 지정 형식(-Fc)이고 /backups/{DB}-{날짜}-{시각}.dump에 둔다.
# BACKUP_KEEP_DAYS일이 지난 덤프는 지운다. 되살리기는 restore.sh다.
set -eu

DIR=/backups
BACKUP_TIME=${BACKUP_TIME:-04:00}
BACKUP_KEEP_DAYS=${BACKUP_KEEP_DAYS:-14}

log() { echo "[backup] $(date '+%Y-%m-%d %H:%M:%S') $*"; }

dump() {
  name="$PGDATABASE-$(date +%Y%m%d-%H%M%S).dump"
  part="$DIR/.$name.part"
  if pg_dump -Fc -f "$part"; then
    mv "$part" "$DIR/$name"
    log "덤프를 떴다: $name ($(du -h "$DIR/$name" | cut -f1))"
  else
    rm -f "$part"
    log "덤프에 실패했다" >&2
    return 1
  fi
  find "$DIR" -maxdepth 1 -name "$PGDATABASE-*.dump" -mmin +$((BACKUP_KEEP_DAYS * 1440)) -print -delete \
    | while read -r old; do log "보관 기간이 지나 지웠다: $(basename "$old")"; done
}

# 처음에는 루트로 떠서 폴더 주인을 postgres로 바꾼 뒤, postgres 사용자로 다시 돈다.
if [ "$(id -u)" = "0" ]; then
  mkdir -p "$DIR"
  chown postgres:postgres "$DIR"
  chmod 700 "$DIR"
  exec gosu postgres sh "$0" "$@"
fi

case "${1:-loop}" in
now)
  dump
  ;;
loop)
  log "매일 $BACKUP_TIME에 덤프를 뜨고 ${BACKUP_KEEP_DAYS}일 동안 둔다"
  trap 'exit 0' TERM INT
  last_day=""
  while :; do
    today=$(date +%Y-%m-%d)
    if [ "$(date +%H:%M)" = "$BACKUP_TIME" ] && [ "$today" != "$last_day" ]; then
      last_day=$today
      dump || true
    fi
    sleep 20 &
    wait $!
  done
  ;;
*)
  echo "쓰는 법: sh backup.sh [now]" >&2
  exit 2
  ;;
esac
