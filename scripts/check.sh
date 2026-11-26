#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Gate: every check must pass before a merge to main.
# Prints one line per step and ends with "gate exit=<code>".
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
step "cargo test" cargo test --workspace --locked
step "npm ci" npm ci --no-audit --no-fund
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
