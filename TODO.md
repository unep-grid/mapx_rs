# TODO

Open work of MapX 2.0 ([PLAN.md](PLAN.md) §5). Take the first open item; tick it
with a one-line outcome and commit when merged. Architectural choices live in
[docs/decisions.md](docs/decisions.md).

## Completed foundations (M0 – M5a)

History is in `git log`; summary of what is already live on `main`:

- **M0–M2 (Shell & UI)**: Rust + npm workspaces, Docker/Traefik stack, `npm run check` gate, MapX style & 8 themes (D-14), `/gallery` single UI oracle, full-bleed MapLibre shell, 10-language i18n + RTL.
- **M3 (Auth & projects)**: Email-code login, HttpOnly sessions, roles (`root`, `admin`, `publisher`, `member`, `guest`, `developer`), project browser/settings/members/invitations/creation/deletion, account & root user management.
- **M4 (Read)**: PostGIS MVT vector tiles, vector/raster views & legends, view extent & badges, inline filters, read attribute table, metadata window, Meilisearch catalog & search, drag-and-drop views order.
- **M5a (Authoring)**: Resumable upload pipeline & Upload Manager, local file drop (`gj` views), Notification Center, View Editor (general, vector source, raster/WMS, custom code, full round-trip), **Multi-user Vector Table Editor** (`axum` WS, PostgreSQL locks, keyset pagination, cell/geom/schema/row/repair ops, mock geom dialog).

---

## Open — M5 Authoring (in order)

1. [x] **Vector style editor** — style window on library components (colour, symbol, palette pickers, sortable rules, section rail), attribute selector, live preview switch, server auto style classes (jenks/quantile/equal/heads-tails) (b6d5d1a).
### Go/no-go block — new view types (before stories)

2. [x] **View type registry** — `web/src/views/view-types/` (contract + vt/rt/cc/sm/gj: decode, capabilities, not-drawn notice, map renderer with update/dispose) drives decode, action bar, tools, panel and `ViewLayers`; `view_edit/` split into form, general, sections, write. Legend and editor sections stay per type until vp/vr need them (866b4f7).
3. [x] **Hosted sources on S3** — `.pmtiles` uploads checked (v3 header) and stored as `sources/<id>/<sha256>.pmtiles` in the object store, `pmtiles` sources with vector-source ACL, bounded range reader ready for the view route (item 4); COG kind with item 5; D-20, docs/hosted.md (7d95380).
4. [x] **PMTiles views (vp)** — upload makes a `vp` view; `GET|HEAD …/views/{v}/file` byte ranges from S3 (view ACL, ETag); map draws `pmtiles://` vector (vt style, legend filters) or raster; style window picks archive layer and field (`hosted` save); e2e through SeaweedFS; no auto classes/table/download (no PostGIS table) (ea2df94).
5. [x] **Hosted raster views (vr)** — GeoTIFF → COG (GoogleMapsCompatible, size-watched) with band stats, `cog://` tiles coloured in 2 workers (geotiff + zartigl 0.16.5 ramps), raster style window, ramp legend in the card; D-21, docs/hosted.md (196355d).
   5b. [x] **Raster style modes** — style `mode` continuous | rgb | hillshade (all parts kept), band histograms at upload, Horn relief in the workers, window with mode switch + sections, Histogram and SliderField in the library (d197144).
6. [x] **Dashboard runtime (minimal)** — `web/src/dashboard/`: widgets declared by a view type (`ViewTypeModule.widgets`, registry by kind) or decoded from a stored MapX 1 dashboard (sizes and layout kept, script never decoded: a note in its card); mounted with the view, kept while the panel is closed, error boundary per card; handle merged at the bottom end like the controls (`PanelHandle` edge/surface), panel below the map controls; docs/views.md "Dashboard" (2ed85ad).
   6b. [x] **Views filters and author** — the author email instead of "Myself" (to the author and project members only, "Author" otherwise); filters by features (dashboard, time slider, custom style) and rights (this project / other projects, editable / read only, public / restricted), denser facets in up to three columns (cfc07c1).
7. [x] **Zartigl views (vz)** — `@fxi/zartigl` custom layer; view data in the zartigl snippet shape (catalog entry, source, style override, time range, GeoVideo options); full lifecycle (init, suspend/resume on hide and theme reload, destroy, layer order); dashboard widget (time, depth, playback, legend, time series on click) written generic so a time-enabled `rt` (WMS-T/WMTS-T) reuses it: it replaces the legacy time-legend `extension` widgets (88 prod views); editor with catalog picker and zartigl style. Done: one 4D cube card (date + calendar in its header, scrub chart over time or depth, depth rail, borderless control bar, play only from GeoVideo), style window with live preview, create dialog types, dev seed (6b44098).
   7c. [x] **Theme tokens** — one Tailwind name per `--mx_ui_*` (theme/tokens.ts, test against index.css, retired synonyms banned in the sources); button/badge borders on `mx_ui_border`, checkbox outline on `text_faded`, checked checkbox/switch on `input_accent`; docs/design.md token table (e6d82ce).
   7d. [ ] **Adaptive dashboard** (next, before 7a) — the panel sized to its content and never hiding it (legacy-like): auto, vertical and horizontal layouts, size buttons, flex placement of cards of predictable sizes; several cube cards side by side.
   7e. [ ] **Zartigl explorer** — the layer name in the vz widgets opens the catalog picker of the vz editor in a window: a temporary switch ("exploring" badge, back to the view), "Create a view with this config" for publishers; zartigl catalog only (WMTS/WMS later, as rt).
   7f. [ ] **User-code sandbox spike** — docs/user-code.md: `web/src/sdk/` protocol and resolver registry (one RPC layer for both SDK directions), `SandboxFrame` (separate widget origin, CSP from the hosts a widget declares) in `WidgetCard` and the cc legend, guest kit `mapx` v2 plus a legacy shim (`mx.helpers` subset: el, elAuto, svg, objToParams, modal, getViewLegend, getApiUrl, moduleLoad; a view-scoped `map` proxy with sync reads from a mirror and async writes; vendored ECharts/d3/chroma/csv); three legacy widgets (Highcharts→ECharts, a setFilter select, a map-interacting cc); dry-run over the local dump: share running unchanged on the shim, then converted (counts only).
   7g. [ ] **Source picker (D-24)** — one search browser and one source picker everywhere a source is chosen (toolbox, view editor source and mask, raster, code; joins and overlap later), in `/gallery` and docs/design.md. Steps, one branch each:
       1. [x] Server: `GET /projects/{id}/sources/search` (read or edit, type, geometry, editor, tag, dates, rows, sort, pages, facets); addresses to members only (53cfea4).
       2. [x] `SearchBrowser` + `PickerField` in the library, gallery entries, tests (mock resolver); a chosen filter stays offered, rows of another scope never shown (5a831b3).
       3. [x] `SourcePicker` + the four callers moved; `SourcePickerDialog` and the two former routes removed; en/fr strings; scope sent apart (`accept`, `accept_geometry`) so facets stay inside it; a test forbids any other source search (a5dd62a).
       4. [x] Preview route (coverage bins of a vector source, extent of a hosted file) and its thumbnail. `CoverageThumbnail` in the library; at most 20 000 rows read, in WGS 84 (6ec2099). Later: a real tile thumbnail of hosted files.
       5. [x] `users` resolver (`UserPicker`: members of a view, by role, by pages); attributes stay `SearchSelect` (local lists, D-24). Zartigl catalog picker: see Questions. (a47ac60)
8. [ ] **Go/no-go review** — measured note in `docs/` + decisions (D-22 view types, D-23 user code): vp styled end to end; ~1 GB COG uploaded, converted, shown and restyled without main-thread blocking; vz GeoVideo continuous playback with widget, no leak after 20 open/close (memory, WebGL contexts); sandbox isolation (no session, cookie, app DOM or storage, undeclared host), RPC p95 < 5 ms, no iframe/listener leak after 20 open/close, ≥ 50 % of shapes unchanged on the shim and ≥ 80 % converted or for review; gate green; 8 themes consistent. No-go on user code: built-in widgets plus a declarative ECharts widget only.

### Then

9. [ ] **Story player** — modern clean rewrite reading legacy story documents as-is; fixture stories as tests.
10. [ ] **Story editor** — structure (steps, slides) and visual editing (map state, media) in-place inside the player.
11. [ ] **Toolbox tools** — remaining "Soon" entries, one item each in toolbox order (spotlight, overlap, mirror, etc.).
12. [ ] **Source management & metadata editor** — source settings, services, edit ACL, delete with dependency check, legacy metadata form (GEMET/keywords lookup + validation).
13. [ ] **Cross-project views & table joins** — share/import external views across projects; tabular-to-vector table join by key.

## Open — M6 & M7

14. [ ] **Map Draw tool** — plug interactive map Draw into the table editor's `GeometryEditorProps` (replacing `GeometryMockDialog`).
15. [ ] **Dashboards (full)** — on the minimal runtime (item 6) and the sandbox (7b): built-in chart/filter widgets, developer dashboard editor, batch conversion of legacy widgets and cc views per script shape (sending prod code to an LLM service needs the user's OK), external SDK on `web/src/sdk/`.
16. [ ] **Production rehearsal (M7)** — prod-scale dump/tile/edit load test, read-only legacy import role (D-13), CSP hash for theme boot script, Rust crate notices.

---

## Key follow-ups

- **Hosted objects sweep** (D-20): remove store keys `sources/<id>/` with no source (deleted sources, a store write lost before a crash), with source management (item 12).
- **Source table editor races** (`_tmp/revue-modularisation-2026-12-02.md`, reproduce first): a sort/search change during `fetchPage` is dropped while a request is in flight; `handleUndo`/`handleRedo` move history stacks before the server confirms.
- **Palette contrast (WCAG AA)**: fix faded text (`--mx_ui_text_faded`) and MapX blue link contrast in themes, then re-enable `color-contrast` in `web/e2e/lib/axe.ts`.
- **Main-thread startup**: profile and split the ~550 ms startup long task.
- **Views list payload**: serve a lighter list shape and load full view documents on demand.
- **Cross-tab sessions**: broadcast sign-in / sign-out via `BroadcastChannel`.
- **Email & account hygiene**: account merge for duplicates; invite list & cancel pending invitations.
- **Read attribute table convergence**: migrate read-only `AttributeTable.tsx` from Tabulator to the shared `@tanstack/react-table` + `@tanstack/react-virtual` grid (D-8) with keyset paging.
- **Theme manager**: edit every interface colour of a theme (the mapx-style keys, legacy Theme Manager: visible, colour, opacity, font), import/export/duplicate; needs 7c first.
- **Project theme (`theme_ref`)**: apply project default theme once the theme manager lands.
- **Auth hardening**: per-client rate limits behind trusted proxy, durable mail queue, origin check.
- **Style classes edge cases**: boolean categories typed (not strings) in auto style; keep a terminal single-value class (0/1 columns); class counts follow `includeUpperBoundInInterval` at interior breaks; Codex #3/#8/#15 of the style review (lighter general form, server check of custom JSON, ViewsProvider id set).

## Open questions

- **Message and view-type colours in the theme**: danger/success/warning and the vt/rt/gj/sm/cc ring colours are constants (as legacy `mx_variables.css`), so a theme cannot set them. *Default: add them as theme keys in mapx-style (a change of the shared style package).*
- **Root "Disable" account** uses legacy `hidden` flag (no sign-in, sessions ended, memberships kept). *Default: keep as-is.*
- **Project deletion**: currently blocks when other projects reference a source (instead of legacy cascade delete). *Default: keep safe block.*
- **Archiving a project**: no UI switch yet. *Default: root-only toggle in project settings, alongside featured curation.*
- **Zartigl catalog picker**: `ViewEditZartigl.tsx` still wires its own `SearchSelect` to the layer catalog; the file is part of the uncommitted `feat/zartigl-configurator` work, so it was left alone. *Default: after that branch is merged, move it to a `SearchPicker` with a catalog resolver (D-24).*
- **Edit access of a view**: groups and members were one field (as legacy); members now have their own field (`UserPicker`, searched by pages, filtered by role), groups keep theirs. *Default: keep the two fields.*
- **Public contact with a publisher**: addresses show to project members only, never to the public; a guest has no way to report a problem on a view or a source. *Default: a "Report a problem" form on the view metadata, relayed by the server to the editor (address never sent to the browser), rate-limited.*
