#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Copy legacy user_data to the dev stack's S3 bucket and report how the files
# link to the restored legacy database (crates/files, docs/storage.md).
#
#   sh scripts/legacy-files.sh [user_data dir] [mapx-files options, e.g. --dry-run]
#
# Endpoint and credentials are read from the running containers, like
# stack-smoke.sh, and passed through the environment, never on the command
# line. The link report needs the scratch database from legacy-restore.sh
# (MAPX_LEGACY_DB, default mapx_legacy). Prints summary lines only and ends
# with "files exit=<code>".
set -u
cd "$(dirname "$0")/.." || exit 2

fail() { echo "FAIL $1"; echo "files exit=${2:-1}"; exit "${2:-1}"; }
dc() { docker compose -p mapx-rs -f docker/compose.yml "$@"; }
published() { dc port "$1" "$2" 2>/dev/null | sed -n 's/.*:\([0-9][0-9]*\)$/\1/p' | head -n 1; }

dir=${MAPX_USER_DATA:-_legacy_data/user_data}
case ${1:-} in
  ""|-*) ;;
  *) dir=$1; shift ;;
esac
[ -d "$dir" ] || fail "user_data directory not found (pass it as first argument)" 2
db=${MAPX_LEGACY_DB:-mapx_legacy}
case $db in
  ""|*[!a-z0-9_]*) fail "db name must match [a-z0-9_]+" 2 ;;
esac

# Build before any credential is in the environment of a child process.
cargo build -q --release --locked -p mapx-files 2>/dev/null || fail "cargo build failed (cargo build -p mapx-files)" 2

s3_port=$(published s3 8333)
db_port=$(published db 5432)
[ -n "$s3_port" ] && [ -n "$db_port" ] || fail "stack not running (npm run stack:up)" 2

MAPX_S3_ACCESS_KEY=$(dc exec -T s3 printenv AWS_ACCESS_KEY_ID 2>/dev/null) || fail "cannot read S3 credentials" 2
MAPX_S3_SECRET_KEY=$(dc exec -T s3 printenv AWS_SECRET_ACCESS_KEY 2>/dev/null) || fail "cannot read S3 credentials" 2
PGUSER=$(dc exec -T db printenv POSTGRES_USER 2>/dev/null) || fail "cannot read db credentials" 2
PGPASSWORD=$(dc exec -T db printenv POSTGRES_PASSWORD 2>/dev/null) || fail "cannot read db credentials" 2
MAPX_S3_ENDPOINT="http://127.0.0.1:$s3_port"
MAPX_LEGACY_DATABASE_URL="postgres://127.0.0.1:$db_port/$db"
MAPX_USER_DATA=$dir
export MAPX_S3_ACCESS_KEY MAPX_S3_SECRET_KEY MAPX_S3_ENDPOINT PGUSER PGPASSWORD \
  MAPX_LEGACY_DATABASE_URL MAPX_USER_DATA

exec target/release/mapx-files "$@"
