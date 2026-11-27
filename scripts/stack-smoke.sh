#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Smoke test of the running dev stack: every public host must answer through
# Traefik, PostGIS must be installed and S3 must enforce signed requests.
# Ports and credentials are read from the running containers, so overrides
# in docker/.env are honoured. Prints one line per check and ends with
# "smoke exit=<code>".
set -u
cd "$(dirname "$0")/.." || exit 2

tries=${MAPX_SMOKE_TRIES:-30}
case $tries in
  ""|*[!0-9]*) echo "MAPX_SMOKE_TRIES must be a positive integer"; echo "smoke exit=2"; exit 2 ;;
esac
if [ "$tries" -lt 1 ] || [ "$tries" -gt 600 ]; then
  echo "MAPX_SMOKE_TRIES must be 1..600"; echo "smoke exit=2"; exit 2
fi
status=0

# -p overrides COMPOSE_PROJECT_NAME, which could otherwise point at legacy.
dc() { docker compose -p mapx-rs -f docker/compose.yml "$@"; }

# published <service> <container port> -> host port, empty if not running
published() { dc port "$1" "$2" 2>/dev/null | sed -n 's/.*:\([0-9][0-9]*\)$/\1/p' | head -n 1; }

port=$(published traefik 80)
s3_port=$(published s3 8333)
if [ -z "$port" ] || [ -z "$s3_port" ]; then
  echo "FAIL stack not running (npm run stack:up)"
  echo "smoke exit=1"
  exit 1
fi
s3_key=$(dc exec -T s3 printenv AWS_ACCESS_KEY_ID 2>/dev/null)
s3_secret=$(dc exec -T s3 printenv AWS_SECRET_ACCESS_KEY 2>/dev/null)

# check <name> <url> <expected status> <expected body substring> [curl args...]
check() {
  name=$1 url=$2 want=$3 needle=$4
  shift 4
  i=0
  while :; do
    body=$(curl -s --noproxy '*' --max-time 5 "$@" -w '\n%{http_code}' "$url" 2>/dev/null) || body=$(printf '\n000')
    code=$(printf '%s' "$body" | tail -n 1)
    content=$(printf "%s" "$body" | sed "$ d")
    if [ "$code" = "$want" ] && printf "%s" "$content" | grep -q -- "$needle"; then
      echo "ok   $name ($code)"
      return 0
    fi
    i=$((i + 1))
    if [ "$i" -ge "$tries" ]; then
      echo "FAIL $name (got $code, want $want with '$needle')"
      status=1
      return 1
    fi
    sleep 1
  done
}

check "app.mapx.rs"     "http://app.mapx.rs:$port/"               200 '<div id="root">'
check "app spa route"   "http://app.mapx.rs:$port/some/route"     200 '<div id="root">'
check "api.mapx.rs"     "http://api.mapx.rs:$port/health"         200 '"status":"ok"'
# The app origin proxies the login and roles API only (docs/auth.md, Origin).
check "app /api/auth"   "http://app.mapx.rs:$port/api/auth/session" 200 '"user"'
check "app /api/projects list" "http://app.mapx.rs:$port/api/projects" 200 '"projects"'
check "app /api/projects" "http://app.mapx.rs:$port/api/projects/MX-SMOKE-NONE/role" 404 '"error":"not_found"'
check "app /api other"  "http://app.mapx.rs:$port/api/health"     404 '404'
check "search.mapx.rs"  "http://search.mapx.rs:$port/health"      200 '"available"'
# Public search (docs/search.md): searches only, never keys or documents.
check "search keys hidden" "http://search.mapx.rs:$port/keys"     404 '404'
check "search config"   "http://app.mapx.rs:$port/api/search/config" 200 '"index":"views_{language}"'
check "mail.mapx.rs"    "http://mail.mapx.rs:$port/api/v1/info"   200 '"Version"'
check "traefik.mapx.rs" "http://traefik.mapx.rs:$port/api/version" 200 '"Version"'
check "unknown host"    "http://nope.mapx.rs:$port/"              404 '404' \
  --resolve "nope.mapx.rs:$port:127.0.0.1"
check "s3 anonymous"    "http://127.0.0.1:$s3_port/"              403 'AccessDenied'
check "s3 signed"       "http://127.0.0.1:$s3_port/"              200 'ListAllMyBucketsResult' \
  --user "$s3_key:$s3_secret" --aws-sigv4 'aws:amz:us-east-1:s3'

if dc exec -T db sh -c 'psql -qtA -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "select postgis_lib_version()"' \
  2>/dev/null | grep -q '^3\.'; then
  echo "ok   db (postgis)"
else
  echo "FAIL db (postgis)"
  status=1
fi

echo "smoke exit=$status"
exit "$status"
