#!/bin/sh
# 백업 덤프를 되살린다. backup 컨테이너 안에서 돌린다. 방법은 infra/README.md의 '백업과 복구'에 있다.
#
#   sh restore.sh --check {파일}   임시 DB에 되살려 덤프가 멀쩡한지만 본다. 운영 DB는 읽기만 한다.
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

check_db="${PGDATABASE}_restore_check"
tmp=$(mktemp -d)
cleanup() {
  rm -rf "$tmp"
  if $check; then dropdb --if-exists "$check_db"; fi
}
trap cleanup EXIT
trap 'exit 1' INT TERM

# DB $1을 비우고 덤프를 넣는다. 한 트랜잭션이라 실패하면 DB가 그대로다.
# pg_restore --clean은 덤프에 든 것만 지운다. 덤프를 뜬 뒤 마이그레이션이 만든 표가 남아 되살리기나 다음
# 마이그레이션이 실패한다. 그래서 스키마를 통째로 지운다(결정 0043). public은 처음 상태로 다시 만든다.
replace_db() {
  # 덤프를 먼저 끝까지 읽는다. 깨진 덤프는 DB에 닿기 전에 멈춘다.
  pg_restore --no-owner -f "$tmp/dump.sql" "$file"
  cat > "$tmp/empty.sql" <<'SQL'
set client_min_messages = warning;
do $$
declare name text;
begin
  for name in select nspname from pg_namespace where nspname !~ '^pg_' and nspname <> 'information_schema' loop
    execute format('drop schema %I cascade', name);
  end loop;
end $$;
create schema public authorization pg_database_owner;
grant usage on schema public to public;
comment on schema public is 'standard public schema';
SQL
  psql -X -q -o /dev/null -v ON_ERROR_STOP=1 --single-transaction -d "$1" -f "$tmp/empty.sql" -f "$tmp/dump.sql"
}

# DB $1의 마이그레이션 버전과 표 이름을 한 줄에 하나씩 적는다. Flyway 기록이 없으면 버전은 비운다.
versions() {
  if [ -n "$(psql -X -At -d "$1" -c "select to_regclass('public.flyway_schema_history')")" ]; then
    psql -X -At -d "$1" -c "select version from flyway_schema_history where success and version is not null order by installed_rank"
  fi
}
tables() {
  psql -X -At -d "$1" -c "select tablename from pg_tables where schemaname !~ '^pg_' and schemaname <> 'information_schema'" | sort
}
only_in() { grep -vxFf "$2" "$1" | tr '\n' ' ' | sed 's/ $//'; } # $1에만 있는 줄

if $check; then
  dropdb --if-exists "$check_db" 2>/dev/null
  createdb "$check_db"
  replace_db "$check_db"
  echo "[restore] 확인용 DB에 되살렸다: $(basename "$file")"
  psql -X -d "$check_db" -At -F ' ' -c "
    select '여행', count(*)::text from trip
    union all select '참여자', count(*)::text from participant
    union all select 'Yjs 문서', count(*)::text from yjs_document"
  versions "$check_db" > "$tmp/dump.versions"
  versions "$PGDATABASE" > "$tmp/live.versions"
  tables "$check_db" > "$tmp/dump.tables"
  tables "$PGDATABASE" > "$tmp/live.tables"
  echo "Flyway 버전 $(tail -n 1 "$tmp/dump.versions")"

  # 운영 DB와 버전이 다르면 되살린 뒤 달라지는 것을 미리 알린다.
  again=$(only_in "$tmp/live.versions" "$tmp/dump.versions")
  newer=$(only_in "$tmp/dump.versions" "$tmp/live.versions")
  dropped=$(only_in "$tmp/live.tables" "$tmp/dump.tables")
  if [ -n "$again" ]; then
    echo "[restore] 운영 DB보다 옛 덤프다. 되살린 뒤 API 서버가 뜨면서 다시 적용할 마이그레이션: $again"
  fi
  if [ -n "$newer" ]; then
    echo "[restore] 운영 DB보다 새 덤프다. API 이미지에 들어 있어야 할 마이그레이션: $newer"
  fi
  if [ -n "$dropped" ]; then
    echo "[restore] 덤프에 없어 되살리면 사라지는 표: $dropped"
  fi
  exit 0
fi

echo "[restore] 운영 DB($PGDATABASE)를 $(basename "$file")의 내용으로 바꾼다"
replace_db "$PGDATABASE"
echo "[restore] 끝났다. API·실시간 서버를 다시 띄운다"
