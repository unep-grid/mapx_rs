---
updated_date: '2026-11-26T17:33:52Z'
id: decision-14
title: Protomaps PMTiles basemap, self-hosted, token-driven style
date: '2026-11-26T17:33:49Z'
status: accepted
---
## Context

<!-- SECTION:CONTEXT:BEGIN -->
The map shell (TASK-13) needs a base map that MapX can host itself, recolour with the theme tokens without reloading the map, and ship under a licence compatible with GPL-3.0-or-later. Legacy MapX already uses a Protomaps PMTiles basemap. Requirements: no API key, no third-party tile host at runtime, vector tiles (so light and dark come from the same data), labels in the scripts of the ten UI languages, works offline in development.
<!-- SECTION:CONTEXT:END -->

## Decision

<!-- SECTION:DECISION:BEGIN -->
- Data: Protomaps basemap (vector tiles, Protomaps basemap schema: earth, landcover, landuse, water, boundaries, roads, buildings, places, pois) built from OpenStreetMap. Licence: ODbL 1.0; attribution "© OpenStreetMap contributors" plus Protomaps, shown on the map.
- Format and transport: one PMTiles archive read with HTTP range requests by the `pmtiles` npm package (BSD-3-Clause), registered as a MapLibre protocol (`pmtiles://`). No tile server.
- Style: written in MapX TypeScript (`web/src/map/style.ts`) from the `map` colour tokens; no dependency on `@protomaps/basemaps`. One table maps layer paint colours to tokens; the theme switch applies it with `setPaintProperty` (no `setStyle`, no new map).
- Glyphs: Noto Sans Regular PBF ranges (SIL OFL 1.1, from protomaps/basemaps-assets), self-hosted. No sprite yet. A missing archive or glyph range degrades to background-only or unlabelled map without errors.
- Configuration: `VITE_MAPX_BASEMAP_URL`, `VITE_MAPX_GLYPHS_URL` (build time). Default `/basemap/world.pmtiles` and `/basemap/fonts/{fontstack}/{range}.pbf` under `web/public/basemap/`, git-ignored, filled by `npm run basemap:fetch` (pmtiles CLI `extract` of a Protomaps daily build, zoom 0-6, ~45 MB, plus 256 glyph ranges). Data is never committed.
- Production hosting: the archive and glyphs on a public-read prefix of the S3 store (e.g. `basemap/`), or a CDN in front of it, with CORS allowing GET/HEAD and the `Range` header and exposing `Content-Range`, `Content-Length`, `ETag`. Serving it through the API comes later; a planet build (z0-15, ~120 GB) or a regional extract replaces the dev extract.
<!-- SECTION:DECISION:END -->

## Consequences

<!-- SECTION:CONSEQUENCES:BEGIN -->
- No keys, quotas or terms of a tile vendor; works offline in development; one static file per basemap version (cacheable, versioned by file name).
- MapX maintains its own compact style; new Protomaps schema versions may need style updates (pin the build date).
- Attribution must stay visible on every map view and in exports (ODbL).
- The style uses only the self-hosted font stack; labels in scripts missing from the glyph ranges are skipped. Complex-script shaping (Arabic, Bengali) needs the MapLibre RTL text plugin later.
- Range requests must be allowed by the host and any CDN; `npm run e2e` passes with or without the dev files.
<!-- SECTION:CONSEQUENCES:END -->

## Alternatives

<!-- SECTION:ALTERNATIVES:BEGIN -->
- OpenFreeMap / OpenMapTiles schema: schema under CC-BY 4.0 with its own attribution, usually used from an external host; self-hosting means running a tile server or the full planet file.
- MapTiler, Mapbox, Stadia: API keys, usage quotas and terms of service, data leaves our control; recolouring limited to their style APIs.
- Raster OSM tiles (tile.openstreetmap.org or similar): OSMF tile usage policy forbids heavy app use, no recolouring for themes, blurry labels on high-DPI screens.
<!-- SECTION:ALTERNATIVES:END -->

