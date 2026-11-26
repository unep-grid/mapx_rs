#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Markdown inventory of the legacy database restored by legacy-restore.sh:
# schemas, tables, row counts, sizes, columns, keys and JSON key paths.
# Structure and counts only, no values (scripts/legacy-inventory.sql).
#
#   sh scripts/legacy-inventory.sh <out.md> [db]
#
# Runs only on a database marked 'mapx legacy scratch' by legacy-restore.sh.
# Writes the report to <out.md> (keep it out of git if it is not reviewed),
# prints a one-line summary and ends with "inventory exit=<code>".
set -u
cd "$(dirname "$0")/.." || exit 2

fail() { echo "FAIL $1"; echo "inventory exit=${2:-1}"; exit "${2:-1}"; }
dc() { docker compose -p mapx-rs -f docker/compose.yml "$@"; }

out=${1:-}
[ -n "$out" ] || fail "usage: legacy-inventory.sh <out.md> [db]" 2
db=${2:-${MAPX_LEGACY_DB:-mapx_legacy}}
case $db in
  ""|*[!a-z0-9_]*) fail "db name must match [a-z0-9_]+" 2 ;;
esac
dc exec -T db true 2>/dev/null || fail "db container not running (npm run stack:up)"

# psql <db> [args...]: run psql in the db container as the stack's superuser.
psql_in() {
  target=$1
  shift
  dc exec -T -e PGDB="$target" db sh -c 'psql -qtAX -U "$POSTGRES_USER" -d "$PGDB" "$@"' psql "$@"
}

marked=$(psql_in postgres -v db="$db" 2>/dev/null <<'SQL'
select count(*) from pg_database
where datname = :'db' and shobj_description(oid, 'pg_database') = 'mapx legacy scratch';
SQL
)
[ "$marked" = 1 ] || fail "database $db is not marked 'mapx legacy scratch' (run legacy-restore.sh)" 2

tmp=$(mktemp "${TMPDIR:-/tmp}/legacy-inventory.XXXXXX") || fail "mktemp failed" 2
err=$(mktemp "${TMPDIR:-/tmp}/legacy-inventory.XXXXXX") || { rm -f "$tmp"; fail "mktemp failed" 2; }
trap 'rm -f "$tmp" "$err"' EXIT
trap 'exit 130' INT TERM

start=$(date +%s)
psql_in "$db" < scripts/legacy-inventory.sql > "$tmp" 2>"$err"
rc=$?
if [ "$rc" -ne 0 ]; then
  # Error text may quote data: count it, never print it.
  fail "psql rc=$rc, $(grep -c 'ERROR' "$err") error lines"
fi
mv "$tmp" "$out" || fail "cannot write $out"
echo "wrote $out ($(wc -l < "$out" | tr -d ' ') lines, $(( $(date +%s) - start ))s)"
echo "inventory exit=0"
