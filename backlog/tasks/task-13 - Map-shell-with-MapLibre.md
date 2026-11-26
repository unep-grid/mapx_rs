---
id: TASK-13
title: Map shell with MapLibre
status: To Do
assignee: []
created_date: '2026-11-26T13:19:08Z'
labels:
  - frontend
  - map
milestone: m-2
dependencies:
  - TASK-9
  - TASK-11
priority: high
ordinal: 13000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The map is the centre of MapX: every feature lives around it (menu bar, panels, toolbox). The shell must be in place, responsive and fast before views and tools land, and the theme switch must not reload the map.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 MapLibre GL map fills the app with a base map; position is reflected in the URL and restored on load
- [ ] #2 Layout: menu bar, left panel, right panel and toolbox frame, resizable and collapsible, sizes persisted
- [ ] #3 Theme switch recolours the shell and the base map without reloading the map, checked by an e2e test
- [ ] #4 Layout is usable at 400px width and at desktop sizes, checked by e2e screenshots
- [ ] #5 Base map style and tile source are recorded as a Backlog decision (licence and hosting)
<!-- AC:END -->
