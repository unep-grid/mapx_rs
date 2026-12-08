#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Local dev runner outside Docker (API + Vite with live logs and auto-reload),
# reusing the Docker infrastructure services (db, search, mail, s3).
#
# Usage:
#   sh scripts/dev.sh infra   Start only db, search, mail, s3 in Docker
#   sh scripts/dev.sh api     Run mapx-api locally with watcher (watchexec / cargo-watch)
#   sh scripts/dev.sh web     Run Vite dev server proxying to the local API
#   sh scripts/dev.sh all     Start infra (if needed), then api + web with prefixed logs
set -eu

ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"

# Load optional overrides from docker/.env (same file as docker/compose.yml).
if [ -f "$ROOT/docker/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  . "$ROOT/docker/.env"
  set +a
fi

MAPX_DB_PORT=${MAPX_DB_PORT:-5460}
MAPX_DB_USER=${MAPX_DB_USER:-mapx}
MAPX_DB_PASSWORD=${MAPX_DB_PASSWORD:-mapx_dev_only}
MAPX_DB_NAME=${MAPX_DB_NAME:-mapx}
MAPX_MEILI_PORT=${MAPX_MEILI_PORT:-7700}
MAPX_MEILI_MASTER_KEY=${MAPX_MEILI_MASTER_KEY:-mapx_dev_only_master_key}
MAPX_SMTP_PORT=${MAPX_SMTP_PORT:-1025}
MAPX_S3_PORT=${MAPX_S3_PORT:-8333}
MAPX_S3_ACCESS_KEY=${MAPX_S3_ACCESS_KEY:-mapx_dev_only}
MAPX_S3_SECRET_KEY=${MAPX_S3_SECRET_KEY:-mapx_dev_only_secret}
MAPX_API_ADDR=${MAPX_API_ADDR:-127.0.0.1:3000}

export_api_env() {
  export MAPX_API_ADDR
  export RUST_LOG="${MAPX_RUST_LOG:-mapx_api=debug,tower_http=debug,info}"
  export MAPX_S3_PROXY_BASE_URL="${MAPX_S3_PROXY_BASE_URL-https://mapx.unepgrid.s3.unige.ch/mapx}"
  export MAPX_DATABASE_URL="${MAPX_DATABASE_URL:-postgres://${MAPX_DB_USER}:${MAPX_DB_PASSWORD}@127.0.0.1:${MAPX_DB_PORT}/${MAPX_DB_NAME}}"
  export MAPX_SMTP_URL="${MAPX_SMTP_URL:-smtp://127.0.0.1:${MAPX_SMTP_PORT}}"
  export MAPX_MAIL_FROM="${MAPX_MAIL_FROM:-MapX <noreply@mapx.rs>}"
  export MAPX_AUTH_SECRET="${MAPX_AUTH_SECRET:-dev-only-mapx-auth-key-change-me-0001}"
  export MAPX_COOKIE_SECURE="${MAPX_COOKIE_SECURE:-0}"
  export MAPX_ROOT_IDS="${MAPX_ROOT_IDS:-[910001]}"
  export MAPX_PROJECT_CREATOR_IDS="${MAPX_PROJECT_CREATOR_IDS:-[910002,910005]}"
  export MAPX_DEVELOPER_IDS="${MAPX_DEVELOPER_IDS:-[910006,910007]}"
  export MAPX_AUTH_CODES_PER_EMAIL="${MAPX_AUTH_CODES_PER_EMAIL:-30}"
  export MAPX_APP_URL="${MAPX_APP_URL:-http://localhost:5173}"
  export MAPX_PROJECT_DEFAULT="${MAPX_PROJECT_DEFAULT:-MX-3ZK-82N-DY8-WU2-IGF}"
  export MAPX_SEARCH_URL="${MAPX_SEARCH_URL:-http://127.0.0.1:${MAPX_MEILI_PORT}}"
  export MAPX_SEARCH_KEY="${MAPX_SEARCH_KEY:-${MAPX_MEILI_MASTER_KEY}}"
  export MAPX_SEARCH_EVERY_MIN="${MAPX_SEARCH_EVERY_MIN:-15}"
  export MAPX_SEARCH_PUBLIC_URL="${MAPX_SEARCH_PUBLIC_URL:-http://127.0.0.1:${MAPX_MEILI_PORT}}"
  export MAPX_UPLOAD_DIR="${MAPX_UPLOAD_DIR:-${TMPDIR:-/tmp}/mapx-rs-uploads}"
  export MAPX_S3_ENDPOINT="${MAPX_S3_ENDPOINT:-http://127.0.0.1:${MAPX_S3_PORT}}"
  export MAPX_S3_ACCESS_KEY
  export MAPX_S3_SECRET_KEY
  mkdir -p "$MAPX_UPLOAD_DIR"
}

run_infra() {
  docker compose -p mapx-rs -f "$ROOT/docker/compose.yml" up -d --wait db search mail s3
}

run_api() {
  export_api_env
  if command -v watchexec >/dev/null 2>&1; then
    exec watchexec --restart --exts rs,toml,sql --watch "$ROOT/crates" -- cargo run -p mapx-api
  elif command -v cargo-watch >/dev/null 2>&1; then
    exec cargo watch -w "$ROOT/crates" -x 'run -p mapx-api'
  else
    echo "note: install watchexec or cargo-watch for automatic Rust reload; running once" >&2
    exec cargo run -p mapx-api
  fi
}

run_web() {
  export MAPX_API_PROXY="http://${MAPX_API_ADDR}"
  export VITE_MAPX_ASSET_BASE_URL="${VITE_MAPX_ASSET_BASE_URL:-/s3}"
  exec npm run dev -w web
}

prefix_lines() {
  label=$1
  while IFS= read -r line; do
    printf '%s %s\n' "$label" "$line"
  done
}

run_all() {
  if command -v docker >/dev/null 2>&1; then
    echo "[dev] ensuring Docker infra (db, search, mail, s3) is up..."
    run_infra
  fi
  echo "[dev] starting local API (http://${MAPX_API_ADDR}) and Vite (http://localhost:5173)..."
  api_pid=
  web_pid=
  cleanup() {
    trap - INT TERM EXIT
    [ -n "$api_pid" ] && kill "$api_pid" 2>/dev/null || true
    [ -n "$web_pid" ] && kill "$web_pid" 2>/dev/null || true
    wait 2>/dev/null || true
  }
  trap cleanup INT TERM EXIT

  ( sh "$0" api 2>&1 | prefix_lines "[api]" ) &
  api_pid=$!
  ( sh "$0" web 2>&1 | prefix_lines "[web]" ) &
  web_pid=$!

  wait "$api_pid" "$web_pid"
}

cmd=${1:-all}
case "$cmd" in
  infra) run_infra ;;
  api)   run_api ;;
  web)   run_web ;;
  all)   run_all ;;
  *)
    echo "Usage: $0 [infra|api|web|all]" >&2
    exit 2
    ;;
esac
