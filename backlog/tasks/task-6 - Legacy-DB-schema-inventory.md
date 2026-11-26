---
id: TASK-6
title: Legacy DB schema inventory
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-26T12:24:58Z'
updated_date: '2026-11-26T12:55:19Z'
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
- [ ] #1 Script restores _legacy_data/mapx_light.dump into a scratch DB of the new stack
- [ ] #2 Backlog doc summarises schemas, tables, row counts and JSON fields used by views/sources/projects
- [ ] #3 No dump content is committed or printed beyond summaries
<!-- AC:END -->
