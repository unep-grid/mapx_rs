#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Restore a legacy MapX pg_dump (custom format) into a scratch database of the
# dev stack (compose project mapx-rs). The app's own database is never touched.
#
#   sh scripts/legacy-restore.sh [dump] [db]
#
# dump defaults to _legacy_data/mapx_light.dump in this checkout, then in the
# main checkout (worktrees); db defaults to $MAPX_LEGACY_DB or mapx_legacy.
# Credentials come from the running db container, never from env files.
# Owners and privileges are dropped (--no-owner --no-privileges); restore
# errors (missing extensions, roles...) are counted, never printed.
# Prints a summary and ends with "restore exit=<code>".
set -u
cd "$(dirname "$0")/.." || exit 2

fail() { echo "FAIL $1"; echo "restore exit=${2:-1}"; exit "${2:-1}"; }

# -p overrides COMPOSE_PROJECT_NAME, which could otherwise point at legacy.
dc() { docker compose -p mapx-rs -f docker/compose.yml "$@"; }

dump=${1:-}
if [ -z "$dump" ]; then
  main=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)
  for d in "_legacy_data" "${main%/.git}/_legacy_data"; do
    if [ -f "$d/mapx_light.dump" ]; then dump="$d/mapx_light.dump"; break; fi
  done
fi
[ -n "$dump" ] && [ -f "$dump" ] || fail "dump not found (pass its path)" 2

db=${2:-${MAPX_LEGACY_DB:-mapx_legacy}}
case $db in
  ""|*[!a-z0-9_]*) fail "db name must match [a-z0-9_]+" 2 ;;
esac

dc exec -T db true 2>/dev/null || fail "db container not running (npm run stack:up)"
app_db=$(dc exec -T db printenv POSTGRES_DB 2>/dev/null)
case $db in
  "$app_db"|postgres|template0|template1) fail "refusing to overwrite database $db" 2 ;;
esac

# Run a command in the db container as the stack's superuser.
pg() { dc exec -T -e PGDB="$db" db sh -c "PGUSER=\"\$POSTGRES_USER\"; export PGUSER; $1"; }

log=$(mktemp "${TMPDIR:-/tmp}/legacy-restore.XXXXXX") || fail "mktemp failed" 2
remote=/tmp/legacy-restore.dump
cleanup() { rm -f "$log"; dc exec -T db rm -f "$remote" >/dev/null 2>&1; }
trap cleanup EXIT
trap 'exit 130' INT TERM

echo "dump      $(basename "$dump") ($(du -h "$dump" | cut -f1))"
echo "database  $db"

toc_tables=$(pg 'pg_restore -l' < "$dump" 2>/dev/null \
  | awk '$4 == "TABLE" && $5 != "DATA" { n++ } END { print n + 0 }')
[ "$toc_tables" -gt 0 ] || fail "dump has no tables or is unreadable"

pg 'dropdb --if-exists --force "$PGDB" && createdb "$PGDB"' >/dev/null 2>&1 \
  || fail "cannot recreate database $db"

# A file inside the container allows a parallel restore.
dc cp "$dump" "db:$remote" >/dev/null 2>&1 || fail "cannot copy dump into the container"
start=$(date +%s)
pg "pg_restore --no-owner --no-privileges --jobs=4 --dbname=\"\$PGDB\" $remote" >"$log" 2>&1
rc=$?
secs=$(( $(date +%s) - start ))

errors=$(grep -c 'pg_restore: error:' "$log")
echo "restore   pg_restore rc=$rc, ${secs}s, $errors errors"
# Classes of errors, counts only: messages may quote object definitions.
for class in "tiger" "does not exist" "already exists" "extension" "role" "permission denied"; do
  n=$(grep 'pg_restore: error:' "$log" | grep -c -i -- "$class")
  [ "$n" -gt 0 ] && echo "          $n mention \"$class\""
done

counts=$(pg 'psql -qtAX -d "$PGDB" -F "|"' 2>/dev/null <<'SQL'
select count(*) filter (where c.relkind in ('r', 'p')),
       count(*) filter (where c.relkind = 'v'),
       count(*) filter (where c.relkind = 'm'),
       pg_size_pretty(pg_database_size(current_database()))
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname not in ('pg_catalog', 'information_schema')
  and n.nspname not like 'pg_toast%'
  and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass
                  and d.objid = c.oid and d.deptype = 'e');
SQL
)
IFS="|" read -r tables views mviews size <<EOF
$counts
EOF
[ -n "${size:-}" ] || fail "cannot read the restored database"
echo "tables    $tables restored / $toc_tables in dump"
echo "views     $views views, $mviews materialized"
echo "size      $size"

status=0
# pg_restore exits 1 when it ignored errors; a missing table is a failure.
if [ "$rc" -gt 1 ] || [ "$tables" -lt "$toc_tables" ]; then status=1; fi
echo "restore exit=$status"
exit "$status"
