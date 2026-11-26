---
id: TASK-3
title: Gate script scripts/check.sh
status: Done
assignee:
  - '@claude'
created_date: '2026-11-26T12:24:58Z'
updated_date: '2026-11-26T13:01:19Z'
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
- [x] #1 Runs cargo fmt check, clippy -D warnings, cargo test, cargo deny (licences + advisories)
- [x] #2 Runs npm lint, typecheck, tests and a licence check
- [x] #3 Prints 'gate exit=<code>' as its last line and exits with that code
- [x] #4 npm run check calls it
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Worktree task-3-gate on branch feat/task-3-gate.
2. deny.toml: licence allowlist compatible with GPL-3.0-or-later, advisories deny (yanked too), crates.io as only source, bans warn on duplicates.
3. scripts/npm-licenses.ts (TypeScript, run by node type stripping): reads package-lock.json; policy = prod allowlist + dev-only extras; fails on unknown/missing licences; renders web/public/THIRD_PARTY_NOTICES.md from a hand-written head (shadcn) plus the licence text of every production npm package; --write regenerates, default checks the committed file is current.
4. node:test unit tests first (scripts/npm-licenses.test.ts), typechecked with scripts/tsconfig.json.
5. npm audit policy: production deps fail at moderate, all deps fail at high.
6. Gate steps: cargo deny, scripts typecheck + tests, npm licences, npm audit; last line stays gate exit=<code>.
7. docs/licensing.md updated; second-agent review; gate exit=0; ff merge.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
From TASK-1: scripts/check.sh exists (spdx, fmt, clippy, tests, npm ci, lint, typecheck, vitest, build). Still to add: cargo deny, npm licence check, generated THIRD_PARTY_NOTICES for all bundled npm deps (only shadcn/ui is listed now), npm audit policy (9 moderate dev-only minimatch findings at TASK-1).

Codex review (gpt-6.2-astra, medium): 9 important + 1 nit. Fixed: tailwindcss/tw-animate-css moved to dependencies (CSS ships); deny.toml include-dev, unmaintained/unsound = all; links outside workspaces refused; malformed SPDX terms refused; lockfile licence must match installed manifest; production packages without licence text fail unless a reviewed text exists in scripts/licence-texts/ (react-remove-scroll-bar); npm audit with explicit include flags; .gitattributes eol=lf for notices. Not fully fixed: platform-specific optional production packages (none today) would now fail the gate when absent instead of silently changing the notices.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Gate scripts/check.sh (npm run check) now runs: SPDX headers, cargo fmt, clippy -D warnings, cargo test, cargo deny (licences incl. dev crates, all RustSec advisories, yanked, crates.io only), npm ci, typecheck + node:test of scripts, npm licence check, npm audit (prod >= moderate, all >= high), web lint/typecheck/test/build, compose config; last line gate exit=<code>, exit with that code. scripts/npm-licenses.mts (TypeScript run by node, 11 unit tests) checks package-lock licences against a GPL-compatible policy and installed manifests, and generates web/public/THIRD_PARTY_NOTICES.md (86 production packages + shadcn head); --write regenerates it, the gate fails when stale. docs/licensing.md documents the policy. Verified: gate exit=0, stale notices detected (exit 1). Follow-ups: Rust crate notices for the API binary at first release build; advisory steps need network.
<!-- SECTION:FINAL_SUMMARY:END -->
