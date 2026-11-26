---
id: TASK-17
title: App shell per layout board
status: To Do
assignee: []
created_date: '2026-11-26T21:51:49Z'
labels:
  - frontend
  - design
milestone: m-2
dependencies:
  - TASK-16
priority: high
ordinal: 17000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Rebuild the shell to _design_ref/mapx_contact_05_layout: full-bleed map; side panel 470px floating card top-left (HOME project title + project button, Login + language row, tabs Project's views / Toolbox / Catalog, filter bar, view list), user-resizable, collapsible via top-left 40px handle; map controls 2-column circle grid top-right (zoom, rotate, north, fullscreen, geocoder, dark/vegetation/water toggles, aerial, globe, composer, share, report, docs, source, about), own handle; notification bell bottom-left; feature popup region bottom-right; attribution line bottom-right; corner inset 15px. Views panel (TASK-14) moves into the Project's views tab with view items per board 04.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Layout regions and metrics match board 05 at 1600x1000 (e2e screenshot) and stay usable at 400px
- [ ] #2 Language selector in the side panel drives UI and map labels; theme toggles in map controls
- [ ] #3 Panel handles show/hide panels; side panel width persisted
- [ ] #4 axe clean in a light and a dark theme
<!-- AC:END -->
