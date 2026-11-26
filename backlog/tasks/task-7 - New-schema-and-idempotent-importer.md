---
id: TASK-7
title: New schema and idempotent importer
status: To Do
assignee: []
created_date: '2026-11-26T12:24:58Z'
updated_date: '2026-11-26T13:43:37Z'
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
- [ ] #1 sqlx migrations create the new schema
- [ ] #2 Importer crate loads the legacy dump into it; running twice yields the same state
- [ ] #3 Validation report compares row counts and checksums legacy vs new
- [ ] #4 Importer runs on the light dump in the gate-compatible test suite (skips when the dump is absent)
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented on branch feat/task-7-schema-importer (3 commits). Core schema in migrations/ (mapx_core::db::migrator), importer bridge in crates/importer/migrations (postgres_fdw + typed legacy.mx_* foreign tables, importer.copy_layer with format(%I)). Idempotency: truncate-and-reload (core in one tx, each layer in its own tx, stale layers pruned). Light dump: all 16 entities count+checksum ok, 689/689 layers, 790419/790419 rows, 0 mismatches; 2nd run identical (integration test, ~3.5 min in gate). Offline sqlx via .cargo/config.toml + .sqlx/. chrono rejected (RUSTSEC-2026-0543 unmaintained) -> time. Decision-13 proposed. Docs: docs/schema.md.
<!-- SECTION:NOTES:END -->
