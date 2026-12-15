#!/bin/sh
# 사진 백업. 운영 Compose의 photo-backup 컨테이너가 돌린다(결정 0042).
#
#   sh photos.sh                 DB 백업이 만든 사진 목록을 기다렸다가 받는다. 컨테이너의 기본 명령이다.
#   sh photos.sh now             밀린 목록을 지금 받는다.
#   sh photos.sh check {덤프}     덤프의 사진이 백업에 모두 있는지 본다. 저장소는 건드리지 않는다.
#   sh photos.sh restore {덤프}   덤프의 사진 중 저장소에 없는 것을 되돌려 넣는다. 저장소의 파일을 지우지 않는다.
#
# {덤프}는 backups/ 안의 파일 이름이다. 방법은 infra/README.md의 '백업과 복구'에 있다.
#
#   /backups/photos/lists/{덤프 이름}.list   덤프의 photo 행이 가리키는 파일과 크기. backup.sh가 만든다
#   /backups/photos/lists/{덤프 이름}.done   이 목록의 사진을 받았다
#   /backups/photos/files/trips/…           받은 사진. 모든 덤프가 나눠 쓴다
#
# 사진은 한 번 올리면 바뀌지 않는다. 그래서 백업에 없는 것만 받고, 남은 목록 어디에도 없는 파일만 지운다.
set -eu

DIR=/backups/photos
LISTS=$DIR/lists
FILES=$DIR/files
BUCKET=${S3_BUCKET:-tripcanvas-photos}
RETRY_SECONDS=600
TMP=/tmp/photos

log() { echo "[photo-backup] $(date '+%Y-%m-%d %H:%M:%S') $*"; }

# rclone은 저장소를 'storage'라는 이름으로 안다. 주소와 키는 Compose가 RCLONE_CONFIG_STORAGE_*로 넣는다.
# 저장소가 꺼졌을 때 파일마다 오래 매달리지 않게 한다. 실패하면 이 스크립트가 나중에 다시 한다.
rc() { rclone --stats 0 --retries 1 --low-level-retries 3 --contimeout 5s "$@"; }

list_of() { echo "$LISTS/$(basename "$1" .dump).list"; }

# 받아 둔 사진을 '이름 크기'로 적는다.
pool() { (cd "$FILES" && find . -type f -exec stat -c '%n %s' {} +) | sed 's|^\./||'; }

# 목록 $1의 사진 중 백업에 없거나 크기가 다른 것의 이름을 적는다.
absent() {
  pool > "$TMP.pool" || return 1
  awk 'FILENAME == ARGV[1] { size[$1] = $2; next } size[$1] != $2 { print $1 }' "$TMP.pool" "$1"
}

count() { wc -l < "$1" | tr -d ' '; }

fetch() { # $1 목록
  absent "$1" > "$TMP.need" || return 1
  if [ -s "$TMP.need" ]; then
    # 없는 파일은 rclone이 조용히 건너뛴다. 저장소가 꺼졌거나 버킷이 없는 것과 헷갈리지 않게 먼저 본다.
    if ! rc lsf --max-depth 1 "storage:$BUCKET" > /dev/null 2> "$TMP.err"; then
      log "저장소에 닿지 못했다: $(tail -n 1 "$TMP.err" | cut -c 1-200)" >&2
      return 1
    fi
    if ! rc copy --no-traverse --files-from-raw "$TMP.need" "storage:$BUCKET" "$FILES"; then
      log "사진을 다 받지 못했다: $(basename "$1" .list)" >&2
      return 1
    fi
  fi
  absent "$1" > "$TMP.gone" || return 1
  log "사진을 받았다: $(basename "$1" .list) (모두 $(count "$1")장, 새로 $(($(count "$TMP.need") - $(count "$TMP.gone")))장)"
  if [ -s "$TMP.gone" ]; then
    log "저장소에 없는 사진이 $(count "$TMP.gone")장이다: $(head -n 3 "$TMP.gone" | tr '\n' ' ')" >&2
  fi
  : > "${1%.list}.done"
}

# 남은 목록 어디에도 없는 파일을 지운다. backup.sh는 오래된 덤프를 지울 때 그 목록도 지운다.
sweep() {
  pool > "$TMP.pool" || return 1
  cat "$LISTS"/*.list > "$TMP.keep" || return 1
  awk 'FILENAME == ARGV[1] { keep[$1] = 1; next } !($1 in keep) { print $1 }' "$TMP.keep" "$TMP.pool" > "$TMP.drop" || return 1
  if [ -s "$TMP.drop" ]; then
    while read -r name; do rm -f "$FILES/$name"; done < "$TMP.drop"
    find "$FILES" -mindepth 1 -depth -type d -empty -delete
    log "남은 덤프가 쓰지 않는 사진 $(count "$TMP.drop")장을 백업에서 지웠다"
  fi
}

fetch_pending() {
  fetched=false
  for list in "$LISTS"/*.list; do
    [ -f "$list" ] && [ ! -f "${list%.list}.done" ] || continue
    fetch "$list" || return 1
    fetched=true
  done
  if $fetched; then sweep; fi
}

# 손으로 돌린 now·restore와 주기 작업이 겹치지 않게 한다.
locked() { (flock 9 && "$@") 9> "$TMP.lock"; }

need_list() { # $1 덤프 이름
  list=$(list_of "$1")
  [ -f "$list" ] || { echo "[photo-backup] 사진 목록이 없다: $list" >&2; exit 1; }
}

check() {
  need_list "$1"
  absent "$list" > "$TMP.gone" || return 1
  if [ -s "$TMP.gone" ]; then
    log "백업에 없는 사진이 $(count "$TMP.gone")장이다 (모두 $(count "$list")장)" >&2
    cat "$TMP.gone" >&2
    return 1
  fi
  log "사진이 백업에 모두 있다: $(count "$list")장"
}

restore() {
  need_list "$1"
  absent "$list" > "$TMP.gone" || return 1
  awk 'FILENAME == ARGV[1] { gone[$1] = 1; next } !($1 in gone) { print $1 }' "$TMP.gone" "$list" > "$TMP.have"
  log "저장소에 사진 $(count "$TMP.have")장을 되살린다"
  rc mkdir "storage:$BUCKET" || return 1
  if [ -s "$TMP.have" ]; then
    # 같은 크기로 이미 있는 사진은 건너뛴다. 넣은 뒤 내용(MD5)까지 맞는지 본다.
    rc copy --size-only --files-from-raw "$TMP.have" "$FILES" "storage:$BUCKET" || return 1
    rc check --one-way --files-from-raw "$TMP.have" "$FILES" "storage:$BUCKET" || return 1
  fi
  log "되살렸다: $(count "$TMP.have")장"
  if [ -s "$TMP.gone" ]; then
    log "백업에 없어 되살리지 못한 사진이 $(count "$TMP.gone")장이다" >&2
    cat "$TMP.gone" >&2
    return 1
  fi
}

usage() { echo "쓰는 법: sh photos.sh [now | check {덤프} | restore {덤프}]" >&2; exit 2; }

case "${1:-loop}" in
now)
  locked fetch_pending
  ;;
check | restore)
  [ -n "${2:-}" ] || usage
  # check는 주기 작업과 임시 파일을 나눠 쓰므로 함께 잠근다.
  locked "$1" "$2"
  ;;
loop)
  log "DB 백업의 사진 목록을 기다린다"
  trap 'exit 0' TERM INT
  while :; do
    pause=20
    locked fetch_pending || pause=$RETRY_SECONDS
    sleep "$pause" &
    wait $!
  done
  ;;
*) usage ;;
esac
