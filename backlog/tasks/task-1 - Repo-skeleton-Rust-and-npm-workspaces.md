---
id: TASK-1
title: 'Repo skeleton: Rust and npm workspaces'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-26T12:24:58Z'
updated_date: '2026-11-26T12:36:23Z'
labels:
  - infra
milestone: m-0
dependencies: []
references:
  - PLAN.md
priority: high
type: chore
ordinal: 1000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
MapX 2.0 starts from an empty repo. Every later slice needs a Rust workspace (api, core, importer) and a React app with a shared toolchain, licence headers policy and the layout described in PLAN.md section 3.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Cargo workspace with crates api, core, importer builds
- [x] #2 web/ React + TS + Vite app with Tailwind and shadcn/ui initialised builds
- [x] #3 Root package.json exposes npm scripts dev, build, check
- [x] #4 LICENSE (GPL-3.0-or-later) and SPDX header policy documented
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Worktree ../mapx_rs-task-1 on branch chore/task-1-skeleton.
2. Cargo workspace (edition 2024, resolver 3, shared lints, license GPL-3.0-or-later): crates/core (lib, version fn + unit test), crates/api (axum bin, /health route + test via tower oneshot), crates/importer (bin, clap stub + test).
3. web/: Vite + React + TS, Tailwind v4 (@tailwindcss/vite), shadcn/ui init (components.json, cn util, Button), ESLint flat config, Vitest smoke test.
4. Root package.json as npm workspace (web) with scripts dev, build, check; check runs scripts/check.sh (minimal gate: fmt, clippy -D warnings, cargo test, web lint/typecheck/test/build) printing gate exit=<code>; TASK-3 extends it.
5. LICENSE (GPL-3.0 text) + docs/licensing.md SPDX header policy; SPDX headers on every source file.
6. Review by second agent, fix, gate, ff-merge.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Review: Codex (gpt-6.2-astra, medium) two rounds, 12 findings; all fixed except dependency licence checks, deferred to TASK-3 by scope.
Deviations: shadcn/ui components keep SPDX MIT + notice in web/public/THIRD_PARTY_NOTICES.md (shipped in dist); documented in docs/licensing.md.
npm installs pinned with --before (>=2 weeks old); npm audit: 0 prod vulnerabilities, 9 moderate dev-only (minimatch via eslint toolchain).
Evidence: npm run check -> all 9 steps ok, gate exit=0 (spdx, fmt, clippy -D warnings, cargo test, npm ci, lint, typecheck, vitest, vite build); spdx.sh negative test exits 1.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Repo skeleton for MapX 2.0.
- Cargo workspace (edition 2024, shared pedantic clippy lints, unsafe forbidden): mapx-core (version), mapx-api (axum /health, MAPX_API_ADDR strictly parsed), mapx-importer (clap stub); 9 Rust tests.
- web/: React 19 + TS 6 + Vite 8, Tailwind v4, shadcn/ui (components.json, cn, Button), ESLint strict, Vitest; 3 tests.
- Root npm workspace with dev, build, check; scripts/check.sh minimal gate printing gate exit=<code>; scripts/spdx.sh strict per-type header check.
- LICENSE (canonical FSF GPL-3.0 text, sha256 8ceb4b9e...), docs/licensing.md SPDX policy.
Follow-ups (TASK-3): cargo deny, npm licence check, generated third-party notices for all bundled npm deps, npm audit policy.
<!-- SECTION:FINAL_SUMMARY:END -->
