---
id: TASK-1
title: 'Repo skeleton: Rust and npm workspaces'
status: To Do
assignee: []
created_date: '2026-11-26T12:24:58Z'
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
- [ ] #1 Cargo workspace with crates api, core, importer builds
- [ ] #2 web/ React + TS + Vite app with Tailwind and shadcn/ui initialised builds
- [ ] #3 Root package.json exposes npm scripts dev, build, check
- [ ] #4 LICENSE (GPL-3.0-or-later) and SPDX header policy documented
<!-- AC:END -->
