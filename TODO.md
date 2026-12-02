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
2. [ ] **Story player** — modern clean rewrite reading legacy story documents as-is; fixture stories as tests.
3. [ ] **Story editor** — structure (steps, slides) and visual editing (map state, media) in-place inside the player.
4. [ ] **Toolbox tools** — remaining "Soon" entries, one item each in toolbox order (spotlight, overlap, mirror, etc.).
5. [ ] **Hosted rasters & PMTiles** — S3 storage with range requests, GeoTIFF → COG converter, dedicated raster/PMTiles source & view types with basic statistics and palettes.
6. [ ] **Source management & metadata editor** — source settings, services, edit ACL, delete with dependency check, legacy metadata form (GEMET/keywords lookup + validation).
7. [ ] **Cross-project views & table joins** — share/import external views across projects; tabular-to-vector table join by key.

## Open — M6 & M7

8. [ ] **Map Draw tool** — plug interactive map Draw into the table editor's `GeometryEditorProps` (replacing `GeometryMockDialog`).
9. [ ] **Dashboards & widgets** — widget runtime (ECharts, D3, tables) inside `DashboardPanel`/`WidgetCard`, developer-only dashboard editor, legacy dashboard compatibility.
10. [ ] **Production rehearsal (M7)** — prod-scale dump/tile/edit load test, read-only legacy import role (D-13), CSP hash for theme boot script, Rust crate notices.

---

## Key follow-ups

- **Palette contrast (WCAG AA)**: fix faded text (`--mx_ui_text_faded`) and MapX blue link contrast in themes, then re-enable `color-contrast` in `web/e2e/lib/axe.ts`.
- **Main-thread startup**: profile and split the ~550 ms startup long task.
- **Views list payload**: serve a lighter list shape and load full view documents on demand.
- **Cross-tab sessions**: broadcast sign-in / sign-out via `BroadcastChannel`.
- **Email & account hygiene**: account merge for duplicates; invite list & cancel pending invitations.
- **Read attribute table convergence**: migrate read-only `AttributeTable.tsx` from Tabulator to the shared `@tanstack/react-table` + `@tanstack/react-virtual` grid (D-8) with keyset paging.
- **Project theme (`theme_ref`)**: apply project default theme once the theme manager lands.
- **Auth hardening**: per-client rate limits behind trusted proxy, durable mail queue, origin check.
- **Style classes edge cases**: boolean categories typed (not strings) in auto style; keep a terminal single-value class (0/1 columns); class counts follow `includeUpperBoundInInterval` at interior breaks; Codex #3/#8/#15 of the style review (lighter general form, server check of custom JSON, ViewsProvider id set).

## Open questions

- **Root "Disable" account** uses legacy `hidden` flag (no sign-in, sessions ended, memberships kept). *Default: keep as-is.*
- **Project deletion**: currently blocks when other projects reference a source (instead of legacy cascade delete). *Default: keep safe block.*
- **Archiving a project**: no UI switch yet. *Default: root-only toggle in project settings, alongside featured curation.*
