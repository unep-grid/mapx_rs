---
id: TASK-6
title: Legacy DB schema inventory
status: Done
assignee:
  - '@claude'
created_date: '2026-11-26T12:24:58Z'
updated_date: '2026-11-26T13:10:44Z'
labels:
  - data
milestone: m-1
dependencies: []
references:
  - _legacy_data/mapx_light.dump
priority: high
type: spike
ordinal: 6000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The importer needs a summary of the legacy schema (tables, key columns, row counts, JSON structures) without loading the 1 GB dump into agent context.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Script restores _legacy_data/mapx_light.dump into a scratch DB of the new stack
- [x] #2 Backlog doc summarises schemas, tables, row counts and JSON fields used by views/sources/projects
- [x] #3 No dump content is committed or printed beyond summaries
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Background agent in worktree feat/task-6-schema-inventory.
2. scripts/legacy-restore.sh restores the dump into scratch DB mapx_legacy of the mapx-rs stack.
3. scripts/legacy-inventory.sh/.sql produce a structure-only markdown report.
4. Codex review, fixes, gate, ff merge; summary registered as backlog doc-2.
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
npm run legacy:restore (scripts/legacy-restore.sh) restores _legacy_data/mapx_light.dump into scratch DB mapx_legacy (marked by a DB comment; refuses unmarked or app DBs; fails on any non-tiger pg_restore error, rc>1 or missing tables; per-run container temp file). npm run legacy:inventory writes a structure-only markdown report (no values, no default/CHECK/index bodies; rare or value-like JSON keys masked; type labels bucketed). Result: 703/703 tables, 1.7 GB, ~20 s; summary in backlog doc-2. Key importer facts: 14 core + 689 data tables, no foreign keys (implicit ids and JSONB role arrays, mixed number/string ids), versioned sources/views (pid PK, id repeated), data tables gid + geom 4326 (9 with SRID 0), several JSON fields with multiple shapes, DB-side logic (triggers, cdb_*bins, mx_getgeojsonquery, pgcrypto mx_encrypt) to re-implement or drop. Codex review: 10 findings, data-safety ones applied. Gate exit=0.
<!-- SECTION:FINAL_SUMMARY:END -->
