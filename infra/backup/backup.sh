#!/bin/sh
# PostgreSQL 백업. 운영 Compose의 backup 컨테이너가 돌린다.
#
#   sh backup.sh          매일 BACKUP_TIME(서버 시각, TZ)에 덤프를 뜬다. 컨테이너의 기본 명령이다.
#   sh backup.sh now      지금 한 번 뜬다.
#
# 덤프는 pg_dump 사용자 지정 형식(-Fc)이고 /backups/{DB}-{날짜}-{시각}.dump에 둔다.
# BACKUP_KEEP_DAYS일이 지난 덤프는 지운다. 되살리기는 restore.sh다.
#
# 사진 파일은 photo-backup 컨테이너(photos.sh)가 받는다. 이 스크립트는 덤프를 뜬 뒤 그 덤프의 사진 목록만 적는다.
# 목록을 덤프에서 꺼내므로, 덤프의 photo 행과 받을 파일이 어긋나지 않는다(결정 0042).
set -eu

DIR=/backups
LISTS=$DIR/photos/lists
BACKUP_TIME=${BACKUP_TIME:-04:00}
BACKUP_KEEP_DAYS=${BACKUP_KEEP_DAYS:-14}

log() { echo "[backup] $(date '+%Y-%m-%d %H:%M:%S') $*"; }

# 사진 목록이 없는 덤프마다 목록을 만든다. 한 줄이 '저장소 안의 이름 크기'다. 덤프를 뜬 뒤 꺼졌으면 다음에 만든다.
write_lists() {
  result=0
  for file in "$DIR/$PGDATABASE"-*.dump; do
    [ -f "$file" ] || continue
    list="$LISTS/$(basename "$file" .dump).list"
    [ ! -f "$list" ] || continue
    rows="$LISTS/.rows.part"
    # photo 테이블이 없는 옛 덤프는 빈 목록이 된다.
    if pg_restore --data-only -t photo -f "$rows" "$file" && awk -F '\t' '
      /^COPY / {
        split($0, part, /[()]/)
        n = split(part[2], column, /, */)
        for (i = 1; i <= n; i++) { if (column[i] == "object_key") key = i; if (column[i] == "size_bytes") size = i }
        if (!key || !size) exit 1
        rows = 1
        next
      }
      /^\\\.$/ { rows = 0 }
      rows { print $key, $size }' "$rows" > "$list.part"; then
      mv "$list.part" "$list"
      log "사진 목록을 적었다: $(basename "$list") ($(wc -l < "$list" | tr -d ' ')장)"
    else
      rm -f "$list.part"
      log "사진 목록을 만들지 못했다: $(basename "$file")" >&2
      result=1
    fi
    rm -f "$rows"
  done
  return $result
}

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
  # 새 목록을 먼저 적고 옛 목록을 지운다. 아직 쓰는 사진이 백업에서 빠졌다 다시 받는 일이 없다.
  listed=0
  write_lists || listed=1
  find "$DIR" -maxdepth 1 -name "$PGDATABASE-*.dump" -mmin +$((BACKUP_KEEP_DAYS * 1440)) -print -delete \
    | while read -r old; do log "보관 기간이 지나 지웠다: $(basename "$old")"; done
  for list in "$LISTS"/*.list; do
    name=$(basename "$list" .list)
    if [ -f "$list" ] && [ ! -f "$DIR/$name.dump" ]; then rm -f "$list" "$LISTS/$name.done"; fi
  done
  return $listed
}

# 처음에는 루트로 떠서 폴더 주인을 postgres로 바꾼 뒤, postgres 사용자로 다시 돈다.
if [ "$(id -u)" = "0" ]; then
  # photos/ 아래는 photo-backup 컨테이너가 같은 사용자(postgres의 uid 70)로 읽고 쓴다.
  mkdir -p "$LISTS" "$DIR/photos/files"
  chown postgres:postgres "$DIR/photos" "$LISTS" "$DIR/photos/files"
  # 서버의 배포 사용자가 백업을 읽어 내 PC로 받게 한다. 이 스크립트 폴더의 그룹이 배포 사용자의 그룹이다.
  # 다른 사용자는 이 폴더를 열지 못하므로 그 안의 덤프와 사진에도 닿지 못한다(결정 0043).
  chown "postgres:$(stat -c %g "$(dirname "$0")")" "$DIR"
  chmod 750 "$DIR"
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
