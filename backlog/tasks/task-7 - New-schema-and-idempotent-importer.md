---
id: TASK-7
title: New schema and idempotent importer
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-26T12:24:58Z'
updated_date: '2026-11-26T13:11:52Z'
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
