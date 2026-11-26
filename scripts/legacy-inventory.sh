#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Markdown inventory of the legacy database restored by legacy-restore.sh:
# schemas, tables, row counts, sizes, columns, keys and JSON key paths.
# Structure and counts only, no values (scripts/legacy-inventory.sql).
#
#   sh scripts/legacy-inventory.sh <out.md> [db]
#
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

start=$(date +%s)
dc exec -T -e PGDB="$db" db sh -c 'psql -qtAX -U "$POSTGRES_USER" -d "$PGDB"' \
  < scripts/legacy-inventory.sql > "$out" 2>"$out.err"
rc=$?
if [ "$rc" -ne 0 ]; then
  echo "psql rc=$rc, $(wc -l < "$out.err" | tr -d ' ') error lines (see $out.err)"
  echo "inventory exit=1"
  exit 1
fi
rm -f "$out.err"
echo "wrote $out ($(wc -l < "$out" | tr -d ' ') lines, $(( $(date +%s) - start ))s)"
echo "inventory exit=0"
