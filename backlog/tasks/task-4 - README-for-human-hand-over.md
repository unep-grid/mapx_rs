---
id: TASK-4
title: README for human hand-over
status: Done
assignee:
  - '@claude'
created_date: '2026-11-26T12:24:58Z'
updated_date: '2026-11-26T13:05:22Z'
labels:
  - docs
milestone: m-0
dependencies:
  - TASK-2
  - TASK-3
references:
  - PLAN.md
type: docs
ordinal: 4000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A human must be able to take over quickly: start the stack, run the gate, open the kanban, resume an agent session.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 README covers prerequisites, stack:up, dev, check, backlog browser, task list
- [x] #2 README explains how to resume an agent session from AGENTS.md
- [x] #3 Every command in README is verified to work
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Worktree docs/task-4-readme.
2. README: prerequisites with versions, hosts, stack:up/smoke/down, dev (web) + cargo run for the API, check gate, backlog browser/board/task list/decisions/docs, resume an agent session (continue, AGENTS.md loop), reference folders.
3. Verify every command (stack:down/up after the TASK-6 agent releases the stack).
4. Review, gate, ff merge.
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
README rewritten for hand-over: prerequisites with versions (Node engine range, Rust 1.92, cargo-deny, Docker Compose, Backlog.md, curl with --aws-sigv4), /etc/hosts line, stack:up/smoke/down, local dev (npm run dev, cargo run -p mapx-api), gate and what it runs, notices regeneration, backlog browser/board/task/milestone/decision/doc commands, how to resume an agent session with the AGENTS.md loop. Verified: every backlog command exits 0, backlog browser serves :6420, npm run dev serves :5173, cargo run -p mapx-api answers /health on :3000, stack:down + stack:up + stack:smoke (smoke exit=0), app/api/mail URLs answer. Install commands (cargo install, npm install -g) not re-run: tools already installed, package names checked. Reviewed by Codex; 9 findings applied. Gate exit=0.
<!-- SECTION:FINAL_SUMMARY:END -->
