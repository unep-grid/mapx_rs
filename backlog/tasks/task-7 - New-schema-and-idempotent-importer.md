---
id: TASK-7
title: New schema and idempotent importer
status: Done
assignee: []
created_date: '2026-11-26T12:24:58Z'
updated_date: '2026-11-26T14:23:53Z'
labels:
  - data
  - api
milestone: m-1
dependencies:
  - TASK-2
  - TASK-6
references:
  - _legacy_data/mapx_light.dump
priority: high
type: feature
ordinal: 7000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The legacy data is the most precious asset: a legacy pg_dump must load into the clean-break schema (decision-6) repeatably.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 sqlx migrations create the new schema
- [x] #2 Importer crate loads the legacy dump into it; running twice yields the same state
- [x] #3 Validation report compares row counts and checksums legacy vs new
- [x] #4 Importer runs on the light dump in the gate-compatible test suite (skips when the dump is absent)
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Agent in worktree: core schema as sqlx migrations, offline sqlx cache.
2. Importer reads the scratch legacy DB through postgres_fdw (typed sqlx), copies 689 layers via PL/pgSQL with %I.
3. Truncate-and-reload idempotency, validation report.
4. Codex review (12 findings), fixes, gate, ff merge.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented on branch feat/task-7-schema-importer (3 commits). Core schema in migrations/ (mapx_core::db::migrator), importer bridge in crates/importer/migrations (postgres_fdw + typed legacy.mx_* foreign tables, importer.copy_layer with format(%I)). Idempotency: truncate-and-reload (core in one tx, each layer in its own tx, stale layers pruned). Light dump: all 16 entities count+checksum ok, 689/689 layers, 790419/790419 rows, 0 mismatches; 2nd run identical (integration test, ~3.5 min in gate). Offline sqlx via .cargo/config.toml + .sqlx/. chrono rejected (RUSTSEC-2026-0543 unmaintained) -> time. Decision-13 proposed. Docs: docs/schema.md.

Deferred: staging-then-switch atomic import (M7 rehearsal; import_runs status gates consumers meanwhile); dedicated read-only legacy role for prod; same-database proof via application_name since pg_control_system() is unreadable through postgres_fdw; layer gid sequences not recreated; remaining multi-shape fields (period, dashboard modules, story steps) not normalised; no view->source FK yet; legacy DB logic (triggers, cdb_*bins, mx_encrypt, mx_getgeojsonquery, tilebbox) not ported; .sqlx freshness not checked by the gate; importer test adds ~5 min to the gate.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
New core schema (migrations/, decision-13, docs/schema.md): users (citext email, legacy key never read), projects, members, contacts, external views, themes, translations, countries, gemet, config; sources/views with per-version rows (version id = legacy pid, type per version), editor and reader junction tables; layers schema holds the 689 data tables as-is. mapx-importer reads the marked scratch DB through postgres_fdw (typed sqlx; dynamic layer names only in PL/pgSQL with %I and catalog checks), refuses unmarked targets (comment mapx import target), truncate-and-reload, runs recorded in importer.import_runs. Validation computes the expected side independently from legacy: light dump 21 checks reconcile, unexplained=0; 91/91 users; 0 email collisions (default refuse, --merge-email-collisions remaps); 0 quarantined versions; accepted exclusions 69 members, 2 contacts, 1 editor, 18 themes, 1 external view (dangling refs); 689/689 layers, 790419 rows, 256-bucket digests match. Errors print step + SQLSTATE only. Integration test required by the gate when the fixture is present; two runs identical. Codex review: 12 findings, all addressed or documented. Gate exit=0.
<!-- SECTION:FINAL_SUMMARY:END -->
