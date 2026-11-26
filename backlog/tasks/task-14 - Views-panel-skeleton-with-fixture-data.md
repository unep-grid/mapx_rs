---
id: TASK-14
title: Views panel skeleton with fixture data
status: To Do
assignee: []
created_date: '2026-11-26T13:19:08Z'
labels:
  - frontend
milestone: m-2
dependencies:
  - TASK-13
  - TASK-12
ordinal: 14000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The views panel (catalog list, categories, toggling a view on the map) is the main entry to data in legacy MapX. Building its skeleton on fixture data now lets M4 plug in the real API without redesigning the panel.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Panel lists views from a typed fixture grouped by category, with search by title
- [ ] #2 Toggling a view adds or removes a placeholder layer on the map
- [ ] #3 The list stays smooth with 1000 views (virtualised), checked by a test
- [ ] #4 Keyboard navigation and screen reader labels work, checked by axe and an e2e test
- [ ] #5 Fixture type mirrors the view shape documented in docs/schema.md (TASK-7)
<!-- AC:END -->
