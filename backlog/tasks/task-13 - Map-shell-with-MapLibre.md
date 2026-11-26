---
id: TASK-13
title: Map shell with MapLibre
status: Done
assignee:
  - '@claude'
created_date: '2026-11-26T13:19:08Z'
updated_date: '2026-11-26T17:52:28Z'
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
- [x] #1 MapLibre GL map fills the app with a base map; position is reflected in the URL and restored on load
- [x] #2 Layout: menu bar, left panel, right panel and toolbox frame, resizable and collapsible, sizes persisted
- [x] #3 Theme switch recolours the shell and the base map without reloading the map, checked by an e2e test
- [x] #4 Layout is usable at 400px width and at desktop sizes, checked by e2e screenshots
- [x] #5 Base map style and tile source are recorded as a Backlog decision (licence and hosting)
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Worktree + branch feat/task-13-map-shell.
2. Decision (AC5): Protomaps basemap schema (legacy MapX already uses a Protomaps PMTiles basemap), OSM data (ODbL, attribution), PMTiles extract self-hosted in the S3 store and read by HTTP range requests (pmtiles npm, BSD-3); style written in TS from the map tokens; glyphs/sprites self-hosted (OFL/CC0); assets out of git, fetched by a script; no third-party tile host at runtime.
3. Deps: maplibre-gl (BSD-3), pmtiles (BSD-3); notices updated.
4. Map: fills the app; position in URL hash, restored on load; tests on hash parse/format.
5. Theme: subscribe to theme controller, recolour via setPaintProperty (no setStyle, no map re-creation); e2e asserts same map instance, no style reload, new paint colours.
6. Layout: menu bar, left/right panels (Panel component), toolbox frame; own accessible splitter (role=separator, keyboard), collapse, sizes persisted in localStorage; at <=640px panels become overlay sheets.
7. E2E screenshots at 400px and 1440px; axe on the shell.
8. Docs (docs/map.md), Codex review, gate exit=0, ff-merge.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Coder agent: 7 commits. Codex review (gpt-6.2-astra, medium): 1 blocker (docker image had no basemap path → blank map), 6 major (.mjs worker MIME under nginx; e2e passed with zero geography; hash 1e-7 at high zoom; sheet focus/Escape; no single-pointer alternative to splitter drag (WCAG 2.5.7); OFL text missing for glyphs), 3 minor (basemap copied into dist; status setter leak on failed constructor; test hook in releases) — all fixed (6 commits).
Gate: gate exit=0 incl. e2e (28) and new web build content check.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Map shell: MapLibre 6.18 in a lazy chunk filling the app, Protomaps-schema style written in TS from the map tokens, PMTiles via pmtiles protocol (decision-14: self-hosted OSM/ODbL extract + Noto glyphs with OFL, npm run basemap:fetch into git-ignored .basemap/, served at /basemap/ by a Vite middleware in dev and by nginx mount in docker, 404 when missing). Camera in #map=z/lat/lng hash (plain decimals, restored on load). Shell: menu bar, left/right panels (docked, resizable with accessible Splitter + narrower/wider buttons, collapsible, persisted in mapx:layout), toolbox column; sheets with focus management at <=640px. Theme switch recolours via setPaintProperty only. E2E: generated 4 KB PMTiles fixture, pixel colour of water before/after theme switch on the same map instance, missing-archive case, screenshots at 400 and 1440 px, no overflow, axe both themes. Gate step web-build-check guards dist (notices present, no basemap, no .mjs, no test hook). Verified: gate exit=0. Follow-ups: MapLibre RTL text plugin for Arabic labels; manual check of /basemap/ on the docker stack after rebuild; production public-read S3/CDN prefix.
<!-- SECTION:FINAL_SUMMARY:END -->
