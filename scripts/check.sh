#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Gate: every check must pass before a merge to main.
# Prints one line per step and ends with "gate exit=<code>".
# Advisory steps (cargo deny, npm audit) need network access.
set -u
cd "$(dirname "$0")/.." || exit 2

status=0
log=$(mktemp "${TMPDIR:-/tmp}/mapx-gate.XXXXXX") || { echo "gate exit=2"; exit 2; }
trap 'rm -f "$log"' EXIT

step() {
  name=$1
  shift
  if "$@" >"$log" 2>&1; then
    echo "ok   $name"
  else
    echo "FAIL $name"
    tail -n 30 "$log"
    status=1
  fi
}

step "spdx headers" sh scripts/spdx.sh
step "cargo fmt" cargo fmt --all -- --check
step "prettier" npx --no-install prettier --check --log-level warn .
step "cargo clippy" cargo clippy --workspace --all-targets --locked -- -D warnings
# Data gate: the light-dump importer test (~5 min) runs only when the branch
# touches data paths (committed vs main, staged, unstaged or untracked), or
# when forced with MAPX_GATE_DATA=1 (npm run check:data). It then must run,
# not skip: the dev stack must hold the restored fixture (scratch database
# commented by scripts/legacy-restore.sh).
data_paths='^(migrations/|crates/importer/|crates/core/|\.sqlx/|Cargo\.lock$|scripts/legacy-)'
changed=$( {
  git diff --name-only "$(git merge-base HEAD main 2>/dev/null || echo HEAD)" HEAD
  git diff --name-only HEAD
  git ls-files --others --exclude-standard
} 2>/dev/null | grep -E "$data_paths" | head -n 1)
if [ "${MAPX_GATE_DATA:-0}" = 1 ] || [ -n "$changed" ]; then
  fixture=$(docker compose -p mapx-rs -f docker/compose.yml exec -T db sh -c \
    'psql -U "$POSTGRES_USER" -d postgres -qtAc "select shobj_description(oid, \$\$pg_database\$\$) from pg_database where datname = \$\$mapx_legacy\$\$"' \
    2>/dev/null) || fixture=
  if [ "$fixture" = "mapx legacy scratch" ]; then
    echo "note data paths changed: importer fixture test required"
  else
    echo "FAIL data paths changed but the legacy fixture is absent"
    echo "     (npm run stack:up && npm run legacy:restore)"
    status=1
  fi
  MAPX_REQUIRE_FIXTURE=1
  export MAPX_REQUIRE_FIXTURE
else
  echo "skip importer fixture test (no data paths changed; npm run check:data)"
  MAPX_SKIP_FIXTURE=1
  export MAPX_SKIP_FIXTURE
fi
# Database tests (sqlx::test, docs/auth.md) create and drop their own
# databases on the server named by DATABASE_URL; default: the dev stack db.
if [ -z "${DATABASE_URL:-}" ]; then
  db_port=$(docker compose -p mapx-rs -f docker/compose.yml port db 5432 2>/dev/null | sed 's/.*://')
  db_user=$(docker compose -p mapx-rs -f docker/compose.yml exec -T db printenv POSTGRES_USER 2>/dev/null)
  db_pw=$(docker compose -p mapx-rs -f docker/compose.yml exec -T db printenv POSTGRES_PASSWORD 2>/dev/null)
  if [ -n "$db_port" ] && [ -n "$db_user" ]; then
    DATABASE_URL="postgres://$db_user:$db_pw@127.0.0.1:$db_port/postgres"
    export DATABASE_URL
  else
    echo "note dev stack db not running: database tests will fail (npm run stack:up)"
  fi
fi
step "cargo test" cargo test --workspace --locked
# Licences, RustSec advisories, sources (deny.toml).
step "cargo deny" cargo deny --locked check
step "npm ci" npm ci --no-audit --no-fund
step "scripts typecheck" npx --no-install tsc -p scripts
step "scripts test" node --test 'scripts/*.test.mts'
# Licences of every npm package; web/public/THIRD_PARTY_NOTICES.md current.
step "npm licences" node scripts/npm-licenses.mts
# Audit policy: shipped deps fail from moderate, build/test tools from high.
step "npm audit prod" npm audit --omit=dev --include=optional --include=peer --audit-level=moderate
step "npm audit all" npm audit --include=dev --include=optional --include=peer --audit-level=high
step "web lint" npm run lint -w web
step "web typecheck" npm run typecheck -w web
step "web test" npm test -w web
step "web build" npm run build -w web
# Notices shipped; no basemap data, no .mjs script, no e2e hook (docs/map.md).
step "web build content" node scripts/web-build-check.mts
# Each non-English bundle is its own lazy chunk (docs/i18n.md).
step "web locale chunks" node scripts/i18n-chunks.mts
# End-to-end (docs/e2e.md): runs when the dev stack answers (Mailpit, later
# the API), against this checkout's own Vite dev server unless
# MAPX_E2E_BASE_URL points elsewhere. Skips only without a connection to the
# default app.mapx.rs; HTTP errors fail, and Mailpit is then required
# (scripts/e2e-probe.sh). Needs Chromium: npm run e2e:install.
e2e_line=$(sh scripts/e2e-probe.sh)
case $? in
  (0)
    MAPX_E2E_REQUIRE_MAILPIT=1
    export MAPX_E2E_REQUIRE_MAILPIT
    # Known projects and accounts for the specs (idempotent, dev stack only).
    step "stack seed" npm run -s stack:seed
    step "e2e" npm run e2e -w web
    ;;
  (3) echo "$e2e_line" ;;
  (*) echo "$e2e_line"; status=1 ;;
esac
if command -v docker >/dev/null 2>&1; then
  step "compose config" docker compose -p mapx-rs -f docker/compose.yml config -q
else
  echo "skip compose config (no docker)"
fi

echo "gate exit=$status"
exit "$status"
