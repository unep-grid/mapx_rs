---
id: TASK-5
title: Feature inventory from legacy doc and API
status: Done
assignee:
  - '@claude'
created_date: '2026-11-26T12:24:58Z'
updated_date: '2026-11-26T13:01:49Z'
labels:
  - docs
milestone: m-0
dependencies: []
references:
  - _mapx_doc/docs
  - _mapx/api/modules
priority: high
type: spike
ordinal: 5000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Milestones M2-M6 need concrete tasks. Every legacy doc page (_mapx_doc/docs) and legacy API module (_mapx/api/modules) must be mapped to a milestone so nothing is forgotten.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Backlog doc lists every _mapx_doc page and every _mapx/api/modules entry
- [x] #2 Each entry is mapped to a milestone M2-M7 or marked dropped with a reason
- [x] #3 Open questions found are added to PLAN.md section 9
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Background agent lists every _mapx_doc/docs page and _mapx/api/modules entry (read-only).
2. Map each to M2-M7 or drop with reason; propose task groups per milestone.
3. Verify coverage against find/ls; register as backlog doc; append open questions to PLAN.md section 9.
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Backlog doc-1 "Feature inventory" maps all 48 legacy doc pages (.rst) and all 41 API modules to milestones M2-M7, with proposed task groups per milestone. 15 modules dropped with reasons (Node-only helpers, socket.io/Redis transport, legacy migrations/db layer replaced by sqlx + importer, client-sent SQL endpoints /get/sql and /get/query, string-built SQL templates). rate_limiter moved to M3 (OTP needs it); map composer, spotlight, code share, issue reporter, OGC API Records placed in M6. Coverage verified by script: every page path and module name appears. 17 open questions added to PLAN.md section 9 (user JS sandboxing, SQL endpoints, SSRF-safe mirror proxy, GeoIP, upload protocol, SDK compatibility, API tokens, ...).
<!-- SECTION:FINAL_SUMMARY:END -->
