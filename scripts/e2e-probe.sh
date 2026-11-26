#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Decide whether the gate runs the e2e suite (docs/e2e.md).
#   sh scripts/e2e-probe.sh [default-url]
# Probes MAPX_E2E_BASE_URL, else default-url (http://app.mapx.rs).
#   exit 0  the app answers (status < 400): run the suite; prints nothing
#   exit 3  default URL, no connection: prints the "skip e2e" line
#   exit 1  HTTP error, or an explicit MAPX_E2E_BASE_URL that cannot be
#           reached: prints a "FAIL e2e" line
# Lines name the host only, never credentials, path or query.
set -u

url=${MAPX_E2E_BASE_URL:-}
explicit=1
if [ -z "$url" ]; then
  url=${1:-http://app.mapx.rs}
  explicit=0
fi
# scheme://user:pass@host:port/path?query#frag -> host:port
host=$(printf '%s\n' "$url" | sed -E 's#^[A-Za-z][A-Za-z0-9+.-]*://##; s#[/?\#].*$##; s#^.*@##')

code=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 3 "$url" 2>/dev/null)
rc=$?
if [ "$rc" -ne 0 ] || [ "$code" = 000 ]; then
  if [ "$explicit" = 1 ]; then
    echo "FAIL e2e ($host unreachable; MAPX_E2E_BASE_URL is set)"
    exit 1
  fi
  echo "skip e2e ($host unreachable; npm run stack:up)"
  exit 3
fi
if [ "$code" -ge 400 ]; then
  echo "FAIL e2e ($host answered HTTP $code)"
  exit 1
fi
exit 0
