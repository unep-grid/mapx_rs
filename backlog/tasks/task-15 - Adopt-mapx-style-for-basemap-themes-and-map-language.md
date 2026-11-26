---
id: TASK-15
title: Adopt mapx-style for basemap, themes and map language
status: To Do
assignee: []
created_date: '2026-11-26T21:51:49Z'
labels:
  - frontend
  - map
  - design
milestone: m-2
dependencies: []
priority: high
ordinal: 15000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Correction of TASK-10/TASK-13 (user review 2026-11-26): the basemap must be the published MapX style, not an invented one. @unep-grid/mapx-style (MIT, UNEP/GRID) carries the 8 built-in themes (classic/color/tree/water x light/dark) with mx_ui_* interface tokens and mx_map_* map tokens, UN Geospatial boundaries and mask, label language expressions, and reads the world PMTiles (protomaps_basemap__v0, mapx_borders__v2, bathymetry__v0) from the MapX S3 through the API /s3 proxy, which adds the HCP header 'Authorization: AWS all_users:'. Design refs: _design_ref/mapx_contact_01_color, 06_themes, 07_cartography.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 MapLibre uses @unep-grid/mapx-style: world basemap from <assetBase>/layers/*.pmtiles (dev default https://api.mapx.org/s3), no local basemap files, fetch script, Vite middleware or nginx mount
- [ ] #2 UN boundaries (default) and UN mask render; attribution line follows the design (UNEP/GRID MapX, OSM, UN Geospatial, GEBCO...)
- [ ] #3 Map label language follows the app language switch live (en fr es ru zh ar de bn fa ps), checked by e2e
- [ ] #4 The 8 mapx-style themes drive UI and map: --mx_ui_* variables bound to Tailwind; dark/vegetation/water toggles switch theme without map reload, checked by e2e
- [ ] #5 No runtime request to third-party hosts other than the configured asset base (no unpkg RTL plugin), checked by e2e
- [ ] #6 decision-14 superseded by a decision recording mapx-style, asset hosting and the /s3 proxy contract
<!-- AC:END -->
