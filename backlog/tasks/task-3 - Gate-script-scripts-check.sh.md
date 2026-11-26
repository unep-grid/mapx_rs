---
id: TASK-3
title: Gate script scripts/check.sh
status: To Do
assignee: []
created_date: '2026-11-26T12:24:58Z'
updated_date: '2026-11-26T12:36:23Z'
labels:
  - infra
  - security
milestone: m-0
dependencies:
  - TASK-1
references:
  - PLAN.md
priority: high
type: task
ordinal: 3000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Definition of done requires one gate that proves quality and licence compliance before every merge, and prints an explicit exit line agents can read.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Runs cargo fmt check, clippy -D warnings, cargo test, cargo deny (licences + advisories)
- [ ] #2 Runs npm lint, typecheck, tests and a licence check
- [ ] #3 Prints 'gate exit=<code>' as its last line and exits with that code
- [ ] #4 npm run check calls it
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
From TASK-1: scripts/check.sh exists (spdx, fmt, clippy, tests, npm ci, lint, typecheck, vitest, build). Still to add: cargo deny, npm licence check, generated THIRD_PARTY_NOTICES for all bundled npm deps (only shadcn/ui is listed now), npm audit policy (9 moderate dev-only minimatch findings at TASK-1).
<!-- SECTION:NOTES:END -->
