#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Gate: every check must pass before a merge to main.
# Prints one line per step (with elapsed seconds) and ends with "gate exit=<code>".
# Advisory steps (cargo deny, npm audit) need network access.
# Env overrides:
#   MAPX_GATE_DATA=1   Force the legacy-dump importer fixture test.
#   MAPX_GATE_FRESH=1  Force a full `npm ci` even when node_modules matches package-lock.json.
set -u
cd "$(dirname "$0")/.." || exit 2

gate_t0=$(date +%s)
status=0
tmpdir=$(mktemp -d "${TMPDIR:-/tmp}/mapx-gate.XXXXXX") || { echo "gate exit=2"; exit 2; }
trap 'rm -rf "$tmpdir"' EXIT

# Use sccache automatically when installed (unless the caller already set RUSTC_WRAPPER).
if [ -z "${RUSTC_WRAPPER:-}" ] && command -v sccache >/dev/null 2>&1; then
  RUSTC_WRAPPER=sccache
  export RUSTC_WRAPPER
fi

step() {
  name=$1
  shift
  log="$tmpdir/step.log"
  t0=$(date +%s)
  if "$@" >"$log" 2>&1; then
    dt=$(($(date +%s) - t0))
    echo "ok   $name (${dt}s)"
  else
    dt=$(($(date +%s) - t0))
    echo "FAIL $name (${dt}s)"
    tail -n 30 "$log"
    status=1
  fi
}

# Variant for background lanes: writes into its own log and output file so
# parallel lanes never interleave lines.
lane_step() {
  out=$1
  log=$2
  fail_flag=$3
  name=$4
  shift 4
  t0=$(date +%s)
  if "$@" >"$log" 2>&1; then
    dt=$(($(date +%s) - t0))
    printf 'ok   %s (%ss)\n' "$name" "$dt" >>"$out"
  else
    dt=$(($(date +%s) - t0))
    printf 'FAIL %s (%ss)\n' "$name" "$dt" >>"$out"
    tail -n 30 "$log" >>"$out"
    : >"$fail_flag"
  fi
}

# --- Fast pre-flight checks ---
step "spdx headers" sh scripts/spdx.sh

# Only run `npm ci` when node_modules is missing, package-lock.json changed, or forced.
lock_cksum=$(cksum package-lock.json | awk '{print $1 ":" $2}')
stamp="node_modules/.mapx-lock.cksum"
if [ "${MAPX_GATE_FRESH:-0}" = 1 ] || [ "${CI:-}" = "true" ] || [ ! -d node_modules ] || [ ! -f "$stamp" ] || [ "$(cat "$stamp" 2>/dev/null)" != "$lock_cksum" ]; then
  step "npm ci" npm ci --no-audit --no-fund
  if [ -d node_modules ]; then
    printf '%s\n' "$lock_cksum" >"$stamp"
  fi
else
  echo "skip npm ci (node_modules matches package-lock.json)"
fi

if command -v docker >/dev/null 2>&1; then
  step "compose config" docker compose -p mapx-rs -f docker/compose.yml config -q
else
  echo "skip compose config (no docker)"
fi
if command -v helm >/dev/null 2>&1; then
  step "helm lint" helm lint --strict charts/mapx
else
  echo "skip helm lint (no helm)"
fi

# --- Data gate & DATABASE_URL setup (before spawning Rust lane) ---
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

# --- Parallel stage: Rust || Web & Scripts || Network Audits ---
run_rust_lane() {
  out="$tmpdir/rust.out"
  log="$tmpdir/rust.log"
  fail="$tmpdir/rust.fail"
  : >"$out"
  lane_step "$out" "$log" "$fail" "cargo fmt" cargo fmt --all -- --check
  lane_step "$out" "$log" "$fail" "cargo clippy" cargo clippy --workspace --all-targets --locked -- -D warnings
  if command -v cargo-nextest >/dev/null 2>&1; then
    lane_step "$out" "$log" "$fail" "cargo nextest" cargo nextest run --workspace --locked
    lane_step "$out" "$log" "$fail" "cargo doctest" cargo test --workspace --locked --doc
  else
    lane_step "$out" "$log" "$fail" "cargo test" cargo test --workspace --locked
  fi
  # Licences, RustSec advisories, sources (deny.toml).
  lane_step "$out" "$log" "$fail" "cargo deny" cargo deny --locked check
}

run_web_lane() {
  out="$tmpdir/web.out"
  log="$tmpdir/web.log"
  fail="$tmpdir/web.fail"
  : >"$out"
  lane_step "$out" "$log" "$fail" "prettier" npx --no-install prettier --check --cache --cache-location node_modules/.prettier-cache --log-level warn .
  lane_step "$out" "$log" "$fail" "scripts typecheck" npx --no-install tsc -p scripts
  lane_step "$out" "$log" "$fail" "scripts test" node --test 'scripts/*.test.mts'
  # Licences of every npm package; web/public/THIRD_PARTY_NOTICES.md current.
  lane_step "$out" "$log" "$fail" "npm licences" node scripts/npm-licenses.mts
  lane_step "$out" "$log" "$fail" "web lint" npm run lint -w web
  lane_step "$out" "$log" "$fail" "web typecheck" npm run typecheck -w web
  lane_step "$out" "$log" "$fail" "web test" npm test -w web
  lane_step "$out" "$log" "$fail" "web build" npm run build -w web
  # Notices shipped; no basemap data, no .mjs script, no e2e hook (docs/map.md).
  lane_step "$out" "$log" "$fail" "web build content" node scripts/web-build-check.mts
  # Each non-English bundle is its own lazy chunk (docs/i18n.md).
  lane_step "$out" "$log" "$fail" "web locale chunks" node scripts/i18n-chunks.mts
}

run_audit_lane() {
  out="$tmpdir/audit.out"
  log="$tmpdir/audit.log"
  fail="$tmpdir/audit.fail"
  : >"$out"
  # Audit policy: shipped deps fail from moderate, build/test tools from high.
  lane_step "$out" "$log" "$fail" "npm audit prod" npm audit --omit=dev --include=optional --include=peer --audit-level=moderate
  lane_step "$out" "$log" "$fail" "npm audit all" npm audit --include=dev --include=optional --include=peer --audit-level=high
}

run_rust_lane &
pid_rust=$!
run_web_lane &
pid_web=$!
run_audit_lane &
pid_audit=$!

wait "$pid_rust" "$pid_web" "$pid_audit"

for lane in rust web audit; do
  [ -f "$tmpdir/$lane.out" ] && cat "$tmpdir/$lane.out"
  [ -f "$tmpdir/$lane.fail" ] && status=1
done

# --- Quiet-machine stage: End-to-end (including perf long-task timings) ---
# Runs after Rust/Web builds finish so CPU contention does not skew perf specs.
# Skips only without a connection to the default app.mapx.rs; HTTP errors fail,
# and Mailpit is then required (scripts/e2e-probe.sh). Needs Chromium: npm run e2e:install.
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

gate_dt=$(($(date +%s) - gate_t0))
echo "gate time=${gate_dt}s"
echo "gate exit=$status"
exit "$status"
