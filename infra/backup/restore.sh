#!/bin/sh
# 백업 덤프를 되살린다. backup 컨테이너 안에서 돌린다. 방법은 infra/README.md의 '백업과 복구'에 있다.
#
#   sh restore.sh --check {파일}   임시 DB에 되살려 덤프가 멀쩡한지만 본다. 운영 DB는 건드리지 않는다.
#   sh restore.sh {파일}           운영 DB를 이 덤프의 내용으로 바꾼다. API·실시간 서버를 먼저 멈춘다.
#
# {파일}은 /backups 안의 이름이나 경로다.
set -eu

if [ "$(id -u)" = "0" ]; then
  exec gosu postgres sh "$0" "$@"
fi

check=false
if [ "${1:-}" = "--check" ]; then
  check=true
  shift
fi
file=${1:?"쓰는 법: sh restore.sh [--check] {파일}"}
case "$file" in
/*) ;;
*) file=/backups/$file ;;
esac
[ -f "$file" ] || { echo "[restore] 파일이 없다: $file" >&2; exit 1; }

if $check; then
  db="${PGDATABASE}_restore_check"
  dropdb --if-exists "$db" 2>/dev/null
  createdb "$db"
  trap 'dropdb --if-exists "$db"' EXIT
  pg_restore --no-owner --exit-on-error -d "$db" "$file"
  echo "[restore] 확인용 DB에 되살렸다: $(basename "$file")"
  psql -d "$db" -At -F ' ' -c "
    select '여행', count(*)::text from trip
    union all select '참여자', count(*)::text from participant
    union all select 'Yjs 문서', count(*)::text from yjs_document
    union all select 'Flyway 버전', max(version) from flyway_schema_history where success"
  exit 0
fi

echo "[restore] 운영 DB($PGDATABASE)를 $(basename "$file")의 내용으로 바꾼다"
pg_restore --clean --if-exists --no-owner --single-transaction --exit-on-error -d "$PGDATABASE" "$file"
echo "[restore] 끝났다. API·실시간 서버를 다시 띄운다"
