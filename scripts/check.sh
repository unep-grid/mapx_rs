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
step "cargo clippy" cargo clippy --workspace --all-targets --locked -- -D warnings
# When the dev stack runs with the restored legacy fixture (scratch database
# commented by scripts/legacy-restore.sh), the importer test must run, not skip.
fixture=$(docker compose -p mapx-rs -f docker/compose.yml exec -T db sh -c \
  'psql -U "$POSTGRES_USER" -d postgres -qtAc "select shobj_description(oid, \$\$pg_database\$\$) from pg_database where datname = \$\$mapx_legacy\$\$"' \
  2>/dev/null) || fixture=
if [ "$fixture" = "mapx legacy scratch" ]; then
  echo "note legacy fixture present: importer test required"
  MAPX_REQUIRE_FIXTURE=1
  export MAPX_REQUIRE_FIXTURE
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
if command -v docker >/dev/null 2>&1; then
  step "compose config" docker compose -p mapx-rs -f docker/compose.yml config -q
else
  echo "skip compose config (no docker)"
fi

echo "gate exit=$status"
exit "$status"
