---
id: doc-1
title: Feature inventory
type: specification
created_date: '2026-11-26T13:01:35Z'
updated_date: '2026-11-26T13:01:39Z'
---
Sources (read-only reference):

- Doc pages: `find _mapx_doc/docs -type f \( -name '*.md' -o -name '*.rst' \) | wc -l` = **48** (all `.rst`; no `.md`).
- API modules: `ls _mapx/api/modules | wc -l` = **41** (all directories).
- Mapped: 48/48 pages, 41/41 modules. Dropped: 0 pages, 15 modules.

Milestones: M2 Shell & design system, M3 Auth & projects, M4 Read features,
M5 Authoring, M6 Stories/dashboards/tools, M7 Hardening & handover.
Index pages are mapped to the milestone of their section. Pages that are pure
user guidance (no feature) are mapped to M7 (user documentation port).

## (a) Doc pages

| Path (under `_mapx_doc/docs/`) | Feature summary | Milestone |
|---|---|---|
| advanced-tools/area-intersection-tools.rst | Intersect two vector sources by area, save result as source | M6 |
| advanced-tools/index.rst | Section index for advanced tools | M6 |
| information-developers/index.rst | Links: contributing, URL parameters, search API, SDK docs | M6 (SDK, URL params); dev docs rewritten in M7 |
| introduction/index.rst | Introduction section index | M7 (user docs) |
| introduction/mapx-highlights.rst | Marketing overview of MapX capabilities | M7 (user docs) |
| introduction/mapx-key-concepts.rst | Projects, roles (public, member, publisher, admin, root, developer), data organisation | M3 |
| legal-notices/index.rst | Legal notices section index | M7 |
| legal-notices/privacy-policy.rst | Privacy policy text (data collected, cookies, logs) | M7 (content review for new stack) |
| legal-notices/terms-of-use.rst | Terms of use text | M7 (content review) |
| metadata/editing-metadata.rst | Edit source metadata form | M5 |
| metadata/index.rst | Metadata section index | M4 |
| metadata/structure-metadata.rst | Metadata schema: text, integrity, temporal, spatial, contacts, licences | M4 (display); M5 (edit) |
| project-management/data-catalog-organization.rst | Admin saves default view order and categories (views list state) | M5 |
| project-management/index.rst | Project management section index | M3 |
| project-management/management-members-roles.rst | Add members, assign roles, invite by email | M3 |
| project-management/project-configuration.rst | Project info, appearance/theme, map settings, access settings | M3 |
| sources/edit-vector-source.rst | Concurrent attribute/geometry editing of vector sources | M5 (WebSocket) |
| sources/index.rst | Sources section index | M5 |
| sources/managing-sources.rst | Source settings, services, edit access, delete, revisions | M5 |
| sources/publication-new-sources.rst | Upload vector files, formats, EPSG, validation, publish | M5 |
| sources/table-join-tool.rst | Join tabular source to vector source by key | M5 |
| sources/tips-tricks.rst | Shapefile column caveats, cleaning with Mapshaper | M7 (user docs) |
| story-maps/creation-story-map.rst | Story editor: steps, slides, map states, media | M6 |
| story-maps/index.rst | Story maps section index | M6 |
| story-maps/recommendations.rst | Guidance for building story maps | M6 (in-app help) |
| story-maps/sharing-story-map.rst | Share a story map via link/sharing manager | M6 |
| story-maps/tell-great-story.rst | Storytelling advice | M6 (in-app help) |
| story-maps/tips_tricks.rst | Story map tips (layout, media, performance) | M6 (in-app help) |
| user-interface/draw-tool.rst | Draw features on map, export or save as source | M6 |
| user-interface/geocoder.rst | Place search and zoom (geocoder) | M6 |
| user-interface/index.rst | UI section index, layout overview | M2 |
| user-interface/map-composer.rst | Print layout: dimensions, title, legend, export PNG/PDF | M6 |
| user-interface/menu-bar.rst | Right menu bar: navigation buttons, tools, others | M2 |
| user-interface/problematic-content-report.rst | Report problematic content by email to admins | M6 |
| user-interface/search-tool.rst | Global search of views/sources (Meilisearch), filters | M4 |
| user-interface/sharing-manager.rst | Build share links/embeds for views, project, story | M6 |
| user-interface/toolbox-basics.rst | Toolbox: spotlight, utilities (mirror, cache, version), theme manager | M2 (toolbox, theme manager); spotlight M6 |
| user-interface/work-environment.rst | Project switch, login, language, data catalog filter/sort | M2 (shell, language); login M3; catalog M4 |
| views/attribute-table.rst | Attribute table of a vector view, filter, export | M4 (read); M5 (edit) |
| views/badges.rst | View badges: type, public, edited, shared, validated metadata | M4 |
| views/code-share.rst | Copy view style as code (MapLibre, SDK, etc.) | M6 |
| views/dashboard.rst | Per-view dashboards with charts/widgets | M6 |
| views/download-tool.rst | Download source in chosen format and projection | M6 |
| views/index.rst | View types (vector, raster, story, custom code) and catalog | M4 |
| views/publication-new-view.rst | Create vector, raster (WMS/WMTS), story, custom code views | M5 |
| views/querying-filtering-data.rst | Legend filters, numeric/time sliders, text search in view | M4 |
| views/sharing-views-projects.rst | Share a view into another project, import external view | M5 |
| views/tools.rst | Per-view toolbar (zoom, settings, edit, style, remove, share) | M4 (read tools); M5 (edit tools) |

## (b) API modules (`_mapx/api/modules/`)

| Module | Routes / purpose | Milestone |
|---|---|---|
| archiver_progress | Zip archive builder with progress callback | dropped: Node helper; Rust zip streaming inside downloads (M6) |
| async_spawn | Promise wrapper around child processes (ogr2ogr) | dropped: Node helper; Rust process handling inside upload (M5) |
| authentication | Token/user-key validation, role checks, socket auth middleware | M3 |
| bbox | `GET /get/bbox/` extent of a source/view | M4 |
| chunks | Reassemble chunked uploads sent over socket.io | dropped: socket.io transport; HTTP multipart/resumable upload in M5 |
| db | PostgreSQL read/write pools | dropped: replaced by sqlx pool in api crate |
| db_models | Legacy table models (users, projects, sources) | dropped: replaced by new schema (M1) |
| db_utils | Geometry validation, bulk insert, metadata helpers, pg types | M5 |
| epsg | `GET /get/epsg/codes/full` EPSG list for reprojection | M5 |
| error | Draft error-text translation | dropped: draft; typed API errors + i18n keys |
| event_simple | Minimal event emitter | dropped: Node helper |
| file_formats | `GET /get/file/formats/list` supported upload/download formats | M5 |
| gemet | `GET /get/gemet/search`, `/get/gemet/concept` thesaurus lookup | M5 |
| geoserver | Publish views/sources to GeoServer, `/get/config/geoserver` | M6 |
| health | `GET /health` liveness with rate limit | M7 |
| helpers | Misc helpers, old download cleanup, literal escaping | dropped: generic helpers; cleanup job folds into M6 downloads |
| io | socket.io connect, Redis adapter, emit/notify/echo, test events | dropped: socket.io + Redis; HTTP first, one WebSocket for vector edit (M5) |
| ip | GeoIP table update, client IP resolution, `GET /get/ip` | M7 |
| issue_reporter | `/client/issue/report` email problematic content | M6 |
| keywords | `/client/metadata/keywords/search` metadata keywords | M5 |
| language | Translation dictionaries, import into DB, translate helper | M2 |
| log | `/client/logs/collect` client usage logs | M7 |
| mail | `POST /send/mail/`, auto mails, address validation | M3 |
| migrate | Legacy SQL base, patches, routines, admin migrations | dropped: replaced by new schema + importer (M1) |
| mirror | `GET /get/mirror/` CORS proxy for external resources | M5 (raster views; SSRF guard) |
| ogc_meta | `/ogc_meta/*` OGC API Records catalog (pycsw helpers) | M6 |
| project | Create, list, search, roles, favorite/featured, logos, delete workflow, tiles check | M3 |
| query | `GET /get/query/`, `/get/sql/` client-sent (encrypted) SQL | dropped: client-built SQL; typed endpoints only |
| rate_limiter | Redis-backed rate limiter class | M3 (tower limiter, no Redis; first needed for OTP) |
| route_validation | Query-parameter validation rules | dropped: replaced by serde typed extractors |
| s3_proxy | `GET /s3/*` proxy for S3 objects (pmtiles, files) | M4 |
| schema | JSON-schema validator, api log schema | dropped: replaced by OpenAPI + serde types |
| search | Meilisearch config, index updates, search key, tiles | M4 |
| source | List, metadata, summary, attributes, attribute table edit, join, overlap, download, services, settings, revisions, preview, external | M5 (read parts M4; overlap/download M6) |
| stat | Standard deviation helper | dropped: helper; stats computed in SQL (M4 summary) |
| template | SQL string templates, HTML mail templates | dropped: string SQL forbidden; sqlx queries; mail templates rebuilt in M3 |
| themes | `/client/theme/*` custom UI themes CRUD, schema, validation | M2 |
| tile | `GET /get/tile/:x/:y/:z.:ext` MVT/GeoJSON tiles from PostGIS | M4 |
| tile_check | Check raster view tile/legend URLs, periodic routine | M5 |
| upload | `POST /upload/image/`, `/upload/vector/`, discard | M5 |
| view | Get view(s), lists, create/delete, pin, metadata, raster config, tiles URL, style alt | M4 (read); M5 (create/edit) |

Note: `_mapx/api/routines.js` (not a module) schedules search index updates (M4),
OGC catalog update (M6), GeoIP update (M7), GeoServer sync (M6), download cleanup (M6)
and auto mails (M3). The new API needs one scheduler for these jobs.

## Proposed task groups per milestone

- **M2 Shell & design system**
  - Design tokens + live theme switch (themes module; project and user themes, theme manager).
  - i18n: dictionaries, language switch, translation import from legacy.
  - Components library; map shell (MapLibre), menu bar, toolbox frame, panel sizes.
  - Views panel skeleton (catalog list, categories) with static data.
- **M3 Auth & projects**
  - Email OTP login, sessions, rate limits (OTP, mail), Mailpit e2e.
  - Roles model (public, member, publisher, admin, root, developer) and authorization layer.
  - Projects: list, search, create, configure (info, appearance, map settings, access), favorite/featured, logos.
  - Members and invitations; mail templates; staged project deletion.
- **M4 Read features**
  - Vector tiles (MVT) from PostGIS; bbox; S3 proxy for pmtiles/files.
  - Views: list by project/public, get view, legends, badges, view toolbar (read tools).
  - Filters: legend, numeric/time sliders, text; attribute table (read).
  - Metadata display; source summary/statistics.
  - Meilisearch indexing job + search tool; public search key.
- **M5 Authoring**
  - Upload (vector, image; formats, EPSG, geometry validation) via HTTP resumable upload.
  - Source management: settings, services, edit access, revisions, delete, preview.
  - View editor: create vector/raster/story/custom code views, style editor, raster config, tile check, mirror proxy.
  - Metadata editor (GEMET, keywords); table join; catalog state saving; share view to project.
  - Vector/attribute edit over WebSocket (locks, identity repair).
- **M6 Stories, dashboards, tools**
  - Story maps (editor, reader, sharing); dashboards with ECharts.
  - Sharing manager, code share, downloads (formats, projection, zip, cleanup job).
  - Draw tool, geocoder, area intersection (overlap), spotlight, map composer.
  - Issue reporter; SDK and URL parameters; GeoServer publisher; OGC API Records.
- **M7 Hardening & handover**
  - Health/readiness, usage logs, GeoIP (if kept), privacy-aligned analytics.
  - Prod-scale rehearsal (50 GB), performance, security review (SSRF, uploads, auth).
  - Legal pages review; user and developer documentation port; migration runbook.
