# TODO

Open work of MapX 2.0, per milestone ([PLAN.md](PLAN.md) §5). Take the first
open item; tick it with a one-line outcome when it is merged. Decisions live
in [docs/decisions.md](docs/decisions.md).

## M0 — Foundations (done)

- [x] Repo skeleton: Rust and npm workspaces — 662b2f0
- [x] Docker stack with Traefik on `*.mapx.rs` — 443f152
- [x] Gate `scripts/check.sh` — 59c39fd
- [x] README for human hand-over — 553761d
- [x] Feature inventory ([docs/feature-inventory.md](docs/feature-inventory.md)) — 59c39fd

## M1 — Data (done)

- [x] Legacy DB schema inventory ([docs/legacy-schema.md](docs/legacy-schema.md)) — 3ada261
- [x] New schema and idempotent importer (D-13) — 5154c17
- [x] user_data to S3 migration script (D-12) — 326a013

## M2 — Shell & design system (done 2026-11-27, after the reset)

Done and kept:

- [x] E2E harness with Playwright — e39bc0f
- [x] i18n foundation and language switch (10 languages, RTL) — 411b924

Closed too early and superseded below (review 2026-11-26, rated 2/10: invented
palette and basemap, generic shell far from `_design_ref/`, map labels not UN
compliant nor tied to the language switch):

- [~] Design tokens and live theme switch — b06acfc; palette replaced by mapx-style themes
- [~] Components library and gallery — 03f4a6a; restyled to the boards
- [~] Map shell with MapLibre — 466b421; invented style and local extract removed
- [~] Views panel skeleton with fixture data — fe4593c; model kept, re-skinned as view items

Open, in order. UI items end with a screenshot of http://app.mapx.rs compared
with the boards named.

- [x] **MapX style as a local TypeScript module** (D-14) — 797b4d2; map, themes and labels from the mapx-style port, assets from api.mapx.org/s3
  - `web/src/mapx-style/`: strict TS port of mapx-style (colour, themes,
    CSS variables, layer resolver, style + assets, fonts, language,
    `MapxStyle`) adapted to MapLibre 6; MIT headers and notice; upstream tests ported.
  - Map built from it; assets from `VITE_MAPX_ASSET_BASE_URL`
    (`https://api.mapx.org/s3`); UN boundaries and mask by default.
  - 8 themes drive `--mx_ui_*` and the map; dark / vegetation / water toggles
    switch theme without map reload; preference persisted.
  - Map labels follow the language switch live.
  - Removed: invented style, local basemap, fetch script, Vite middleware,
    nginx/compose mount, invented palette.
  - Checks: e2e with routed asset fixtures (no internet in the gate) for
    requests, language, themes, persistence; opt-in live spec; boards 01, 06, 07.
- [x] **Interface grammar** (D-15) — 63eff26; fonts, cards, MapX components and restyled primitives; gallery grammar sections
  - Noto Sans self-hosted, one weight, measured scale; cards r10 / shadow
    `0 0 14px var(--mx_ui_shadow)` / padding 5; inputs, tabs, checkbox,
    select, modal, list buttons, badges per board 04.
  - New: map control circle button, 2-column control group, panel handle,
    view item (ring toggle, title, badges; open: legend, description, action
    bar), notification bell, feature popup; lucide icons mapped to board 03.
  - Gallery `/gallery` as a design sheet in a light and a dark theme.
  - Checks: axe and token tests; boards 02, 03, 04.
- [x] **Shell per layout board** — 63eff26; board-05 regions and metrics, narrow sheet, views as view items
  - Full-bleed map; 470 px side panel (HOME, login + language, Project's
    views / Toolbox / Catalog, filter bar, view list) resizable and
    collapsible by its 40 px handle; map controls top-right; bell
    bottom-left; popup and attribution bottom-right; 15 px inset; 400 px usable.
  - Checks: e2e metrics at 1600×1000 and 400 px, axe in light and dark; board 05.

## M3 — Auth & projects

Items from [docs/feature-inventory.md](docs/feature-inventory.md) (M3 rows).
The app calls the API on its own origin under `/api` (nginx and Vite proxy),
so the session is an HttpOnly cookie and no cross-site CORS is needed.

- [x] **Login by email code** — MapX modal, single-use code XXX-XXX-XXX-XXX-XXX (75 bits, HMAC, 5 attempts, bound to the mailed address), atomic sign-in, HttpOnly session on the app origin, rate limits, mail from the dictionary in 10 languages, e2e through Mailpit (55c7027)
- [x] **MapX panel grammar** — legacy look from the MapX CSS: raised tabs with curved joins, underlined title, filter field and bar, 60 px cards, legend, description and faded view actions in the gallery, blurred backdrop; kept as legacy against review: no tab underline, advanced filter as a coming-soon toast, handle not inverted when open (69339b0)
- [x] **Views filter bar** — one row: rounded search, activated-views toggle, Filters popover (View type, Rights) with faceted counts and Clear all; icon and count on a panel ≤ 469 px; Features wait for M4 (4cfef68); icon-only Filters with a fixed-width count, toggle greyed out while no view is on, MapX empty list (8450724)
- [x] **Roles and authorization** — legacy rules (root ⊃ admin ⊃ publisher ⊃ member, guest on public projects), root from MAPX_ROOT_IDS (user ids, legacy Helm rootModeMembers), hidden private and inactive projects (404), one guard for project routes, GET /projects/{id}/role, dev accounts seeded with their roles (npm run stack:seed) (3fa995e)
- [x] **Projects: list, search, switch** — GET /projects (visibility from the roles), one project, favourites, default project (MAPX_PROJECT_DEFAULT); project from ?project= or the default, title in the header, "email – role" in the login row; "List of projects" browser rebuilt from legacy (search, scope, role, themes, sort, favourites, featured, archived); races, history and sign-out handled; anonymised dump imported into the dev stack (bf12982). Not yet: logos, featured curation, join.
- [x] **Project views from the API** — GET /projects/{id}/views with the legacy read rules (roles, groups, grants, shared and external views); the panel follows the project and the caller, nothing of a previous caller shown; seeded dev views per reader group; placeholder layers until M4 (0f0c489).
- [x] **Project configuration** — GET/PUT /projects/{id}/settings for admins and root with the legacy validation (titles and alias unique, editor language required, default project public), version check (409), one save at a time; settings dialog from the Toolbox "Projects" tools (info, appearance, map settings, access); seeded e2e admin (3aa3105). Not ported: profanity check, logo, local drafts.
- [x] **Project map settings on open** — project items carry their map settings; position (whole camera, legacy defaults, fit or jump), panning limit (normalised extent), projection and globe button, boundary type and highlighted countries applied on open; URL position wins for the first project; cleared when no project is left; theme waits for the theme manager (2b59ba5).
- [x] **Members** — role manager from the legacy role matrix (contact, admin, publisher, member; one contact; own admin kept; project keeps an admin; stale edits refused), account added by address, roles mail to each user concerned and a summary to the other admins (9e1fd75).
- [x] **Invitations** — admins invite an address (legacy text or own message, mail caps, one open link per address); the link opens the app, the owner of the address signs in and accepts once (D-17: the link never signs anyone in); token kept out of paths, logs and referrers (3d1eb16).
- [x] **Project creation** — root and `MAPX_PROJECT_CREATOR_IDS` (legacy Helm `projectCreators`, user ids) create a private project from an English name (3–50, free in every language); legacy ids; creator admin and contact; opened at once (fe769c6).
- [x] **Project deletion** — archived projects, by root and creators who see them: analysis (what goes, what blocks), typed name, one transaction with data tables dropped; nothing of another project removed (9bcc5bb).

## M4 — Read features

From the feature inventory (docs/feature-inventory.md); legacy is the
reference for behaviour, never for code.

- [x] **Vector tiles** — `GET /projects/{p}/views/{v}/tiles/{z}/{x}/{y}`: PostGIS MVT with the view attributes only, read rules of the view list, masks, any SRID, edge buffer, simplification, caps (features, time, concurrency), no-store; gzip at the app server (852cc63).
- [x] **Vector view layers and legends** — legacy styles (classes, categories, nulls, sprites and patterns, borders, zoom sizes, custom layers) drawn from the tiles; legend under active views, read as the row description; placeholders for the other types (c4150f3). Not yet: symbol labels, bounds from source statistics.
- [x] **Raster and other views** — raster views from their tiles with the legacy source options and their legend image; mirrored views not drawn (said); story map and code views listed, said for later; no placeholders in a project (9d8dbd4).
- [x] **View extent and tools** — context menu of a view row (zoom to all features: stored extent, metadata box, masked table extent; full-size raster legend), icons on the active card (7fa3b30).
- [x] **View badges** — public, metadata issue (legacy checks, joins included, dialog of failed tests), shared, editable or locked, metadata, stats; `editable` and `metadataCheck` from the API (7d40a8f).
- [x] **Filters** — view card with everything inline (legend class filter, description, action bar per type as legacy, settings: values, numeric and time ranges, transparency); source summary API in the mask; list of cards instead of a tree (d10c584).
- [x] **Attribute table (read)** — Tabulator in a floating window (move, resize), continuous scroll from the API, row numbers, follows the view filters; table API in the mask, no spatial column (cedc0df).
- [x] **Metadata and source summary** — metadata window from the badge: view record, source and join parts, attributes, values of the styled attribute; metadata API (visible projects only, no e-mails, external metadata sources only) (094fc95).
- [x] **Search** — Meilisearch index per language (public views of public projects, built aside, swapped as one), search route with hits confirmed in the database, Catalog tab (board 08) (6d29f47).

## M4b — Feedback of 2026-11-27 (before M5)

- [x] **Toolbox complete** — every legacy tool listed in its group, unavailable ones tagged by the access they need (sign in, project, role) or soon; panel resize steps moved to its edge (594788d).
- [x] **Views list order** — the project's list state (nested groups, order) served with its views; drag and drop over the whole list (animated), Alt+arrow moves, legacy list menu (groups, moves, sorts, undo, reset, groupless, folded by default); local copy per project; "Save views list state" for admins (fbd492d).
- [x] **Catalog as legacy** — index in the legacy document shape for aggregators, public search host limited to searches with a search-only key and its toolbox tool; legacy filters (temporal range, keywords, GEMET, places, types) with counts; legacy result cards (direct link, metadata, clickable keywords, places, type, years); "Activate this view" as a temporary view (a catalog view reads in any project) (d2c3375, 4f47aa1).
- [x] **Users and projects lifecycle** — project archive, restore and featured from a menu per row (creators, root; 24ab11f); the account: memberships, mail language, e-mail change by a code to the new address, deletion (316caf4); root user management: list, search, disable, enable, delete (1183654). Creation and members existed.

## M5 – M7

Scope in [PLAN.md](PLAN.md) §5; items written when each milestone starts.

### M5 — Authoring (reviewed 2026-11-29)

Order set with the user (2026-11-29): upload, view edit, table editor, then
the stories (moved up from M6) and the toolbox tools. Projections are parked
(D-19, branch `pilot/projections`). Legacy is the reference for behaviour.

- [x] **Upload pipeline and API** — resumable upload (`POST`, `PATCH` at an offset, status) for publishers, own uploads only; GDAL with the drivers of the extension only into a staging schema, then table, source, view and done state in one transaction; quotas, feature and size caps, row lease per chunk, recovery before serving, hourly sweep; error codes for the UI; docs/uploads.md (3f88c00, e71e713, 00a6996, bd39b9c). Next with it: API tokens for scripts, a mail at the end of long imports, image upload (story editor).
- [x] **Drop files on the map** — GeoJSON, KML, GPX and zipped shapefiles (small files, read in the browser; larger ones go through the source uploader) dropped on the map or picked in Toolbox → Views become local `gj` views: bounded zip reader (shapefile parts only, `.prj` required, CRC checked), worker with a deadline, safe properties, kept per project in IndexedDB, drawn, listed first, popup, remove; e2e drop / pick / reload / remove (f8f97a2, 9ccf163, bc13afa, 6f26d36).
- [x] **Notification center (user 2026-11-29)** — one `notify()` / `task()`; the bell panel is the one place notes show (opens on new notes and job ends, a "New" badge in MapX blue, closes when untouched, said by live regions outside inert areas; no toasts); history per user and project in IndexedDB (1000 per scope, seen marks, heartbeats across tabs); server uploads as live jobs (checked against the caller); dropped files report reading / checking / saving per file; callers moved, late answers filed under who acted (e78bfaa, 7b89074, 0c1dfc7). Follow-up: a server notification table when notes must follow a user across devices.
- [x] **Upload view tool** — "Upload to the project" on a local view opens the upload manager on it: its GeoJSON, title and attributes to pick the view's from, no SRS to give (5aa4880, review fixes). Was: "Upload" on a local view runs the pipeline, one view at a time.
- [x] **Upload manager** — the legacy uploader in the shared window: datasets (shapefile parts zipped in the browser), title, issues, settings (view and its attribute, WMS, download, EPSG search), Send / Remove, Upload all clears what is sent; 8 MiB chunks with progress, retries and resume, cancel; API `createView`, `attribute`, `GET /epsg`; 137 MB checked live (5aa4880, review fixes). Was: the legacy upload flow in the shared window component (React/TS), on the same pipeline.
- [x] **View editor** — one editor per view in its own window (user, 2026-11-29: never inline in the list), sections for metadata, config, style (`vt`), story (`sm`)…; the legacy view document kept as it is (back compatibility, no migration); one typed schema per section (TS forms and checks, Rust server check), written from the legacy schemas; live map preview; saves with a revision (409 on conflict); every fixture view loads and saves back unchanged. Vector, raster (WMS/WMTS, tile and legend check), story map and custom code views. Split (2026-11-29; legacy `view_edit.R` "edit config" is the reference, modernised: one save route, a real 409 instead of the legacy date warning, server checks):
  - [x] **a. Save route and the general section** — `PUT /projects/{p}/views/{v}` with the version read (409 `stale`), own project only, legacy keys and grants kept; `GET .../edit` (selection only) and server searches of projects and members; the editor in its own window (independent stacked windows), legacy fields, chip pickers; e2e save / reload / stale (6b17c76, f20e77f, 913b3f5).
  - [x] **a2. Tables and metadata as independent windows** — keyed window stores, several at once, the same item to the front; closed with their project or view; a table closed while loading is destroyed (96c2c8c, 19ec907).
  - [x] **b. Vector source section** — source layer and mask searched among the sources the caller may pick (legacy readable rule, checked at every save and read), geometry kinds as read (`mapx_source_geometry`), attribute and secondary attributes from the layer, document patched as legacy (style reset on another layer or attribute), sent only when changed; e2e layer change (5c9cb65, e34e66d).
  - [x] **c1. Raster source section** — tiles, legend, size, mirror flag, legend titles, external metadata source (publishers; a link kept, never removed), browser-parsed URLs, image test in the browser; e2e (c343f17, 65dae9c).
  - [x] **c2. WMS helper** — https service, its layers read by the browser in a worker (streaming saxes, size, depth and time bounds, declared encoding), tile and legend URLs generated; the API never fetches user URLs; e2e (eefd5df, 3699740).
  - [x] **d. Custom code section** — code window for developers (`MAPX_DEVELOPER_IDS`): CodeMirror editor, metadata source, saved alone (the general part optional, grants kept), unsaved changes asked in every editor window; no map preview until custom code runs (M6) (0291c75, ddd1b64).
  - [x] **e. Round trip** — every light-dump view saves back JSON-equal (825 of 832; the 7 without an English title refused, as legacy): texts as written, project order kept, parts sent only when changed; create a view from the Toolbox (raster and code views with their metadata source) and delete one, confirmed, locked against saves (45aaf2c, f9f16e2, 452ffe3).
- [ ] **Vector style editor** — the `vt` section: rules, classes, missing values, symbols (board 08).
- [x] **Vector edit** — multi-user attribute & geometry table editor (`axum` WebSocket + PostgreSQL atomic locks `table`/`geometry` without Redis + PL/pgSQL keyset pagination & transactional cell/geom/schema/row/validate/repair ops + React `@tanstack/react-table` v9 / `@tanstack/react-virtual` in `FloatingWindow` + pluggable `GeometryMockDialog` ready for M6 Draw + 100k-row benchmark: 24 ms keyset, 7 ms write + 2-browser Playwright e2e) — 2365ff6
- [ ] **Story player** — rewritten from scratch (modern, clean), the legacy story documents as they are; fixture stories as tests.
- [ ] **Story editor** — structure (steps, slides) and visual (map state, media) in one editor, in place in the player: no separate structure editor.
- [ ] **Toolbox tools** — the "soon" entries, one item each, in toolbox order.
- [ ] **Hosted rasters and PMTiles (after vectors and tables, user 2026-11-29)** — files stored on the S3 store with clean project/source URLs and range requests; a GeoTIFF → COG converter; raster and PMTiles as their own source types (`sources.type`, planned in the legacy `mx_sources` migration) and their own view types, apart from `vt` (which expects a PostGIS table for the style editor statistics); real raster tools to match the vector style tools: basic statistics, palettes. Today's `rt` views stay wrappers of external MapLibre raster sources.
- [ ] **Sources: management** — settings, services, edit access, revisions, delete (when a dependency asks for it).
- [ ] **Source metadata editor** — the legacy form (GEMET and keywords lookup), validation, the metadata check.
- [ ] **Views across projects** — share into another project; import a temporary view as external; manage external views.
- [ ] **Table join** — join a tabular source to a vector one by key.

## Follow-ups

- [x] Transactions ended before every refusal (explicit rollback) in members, invitations, project creation, deletion, settings, view table, tiles and sign-in, as done in account, users and project lifecycle: a dropped transaction keeps its locks until its connection returns to the pool.

- [x] API `/s3/*` read-only proxy to the MapX HCP store (D-14) — ee21844; the stack app reads its basemap through api.mapx.rs/s3
- Report upstream to mapx-style: unpkg RTL plugin call is obsolete with MapLibre 6.
- Contrast of the MapX palette (deferred by the user, 2026-11-26): faded text
  (`--mx_ui_text_faded`, 2.8:1 light / 3.9:1 dark) and MapX blue link text on
  white (2.4:1) are below WCAG AA in every theme. Fix the themes (here and
  upstream), then re-enable `color-contrast` in `web/e2e/lib/axe.ts`.
- CSP hash for the theme boot script in `index.html`.
- Rust crate notices for the API binary at the first release build.
- Production import needs a dedicated read-only legacy role (D-13).
- Upload manager (review P3, kept): a reload after an upload clears the list's undo history; the public EPSG search reads the PostGIS catalog on each uncached query (cached a day per query).
- Main thread at start (measured 2026-11-29, app.mapx.rs, no local view): one long task of 550–620 ms while the app and map start; to profile and split (rule: nothing long on the main thread). Local views: no KML/GPX worker (DOMParser is page-only; 20 MB cap); in a browser without workers, GeoJSON and zips are still read on the page.
- Views list size: the World project sends about 0.5 MB of JSON to a guest (124 kB gzipped since the vector tiles item). Serve a list shape (title, abstract, collections, extent, rights) with the full document on demand.
- Vector tiles: no tile cache (legacy Redis); the browser refetches tiles (`no-store`). Measure on the prod-scale rehearsal (M7).
- Sessions across tabs: a sign-out or sign-in in another tab is not seen by this one (project, views) until it reloads; broadcast session changes (BroadcastChannel) and refresh.
- Project routes read the caller's role and then the data in two statements; a role revoked between them applies to that one answer. Read both in one repeatable-read transaction when edits arrive.
- Views: legacy user-made categories (project view states) and the "all public views" option of the list are not served yet.

- Placeholder view layers: colour by view type (as MapX) instead of a hashed palette slot (M4, with real view layers).
- Emails change often (students, new jobs): every relation is keyed by `users.id`; the email is only the login attribute (unique, editable in one update). Audit of 2026-11-27: memberships, contacts, grants, authorship, sessions and root use ids; `auth_codes` and the rate limits key pending logins by address only. To build: "change my email" (a code mailed to the new address, then one update of `users.email`), and account merge for duplicates.
- Invitations: list and cancel pending ones.
- View summaries: cache them (legacy Redis), keyed by source and mask revision.
- Catalog: "activate this view" in the current project (a temporary external view; tiles need the API to allow it), direct link, keyword and year facets.
- View statistics (legacy activations by country and month, ECharts): need activation logs first.
- Metadata: GEMET keyword labels (legacy asked the GEMET API), M49 names from the dictionary.
- Attribute table on large sources: keyset paging (sort value, gid) instead of offsets, and a cached total.
- Project theme (`theme_ref`): applied when the theme manager lands; until then the theme choice of the user stays.
- Attached panel pattern (docs/design.md, the map controls): reuse it for static-page legends, app-mode dashboard widgets and notifications when they are built.

- Login (docs/auth.md), from the review of 2026-11-27: per-client rate limits
  behind a trusted-proxy setting (Traefik → nginx → API); a durable mail
  queue, so a failed or slow SMTP send neither replaces a working code nor
  shows deliverability; bounded concurrent sign-in attempts before taking a
  database connection; browser checks that a foreign origin cannot sign in
  or out.

## Questions

- Side panel width without dragging (WCAG 2.5.7): the narrower / wider
  buttons shown on a tap of the splitter were never defined (user,
  2026-11-30; gallery: "Splitter step buttons", deprecated). Default: a panel
  width choice in the Toolbox next to "Reset default panel sizes", then the
  tap buttons go.
- Root "Disable" of an account uses the legacy `hidden` flag (no sign-in,
  sessions ended, memberships kept). Default: kept that way; say if legacy
  `hidden` meant something else for you (docs/auth.md, "Users").

- Legacy "developer" role (table join editor for root or developers): MapX 2 has no developer role. Default: the join tools for root only; add a role later if needed.

- Project deletion (PLAN §9): legacy ran a staged session (start, progress,
  commit or stop) and also deleted the views and sources of other projects
  that used the deleted sources. Default taken: analysis and typed name,
  then one transaction; sources used elsewhere block the deletion instead.
  Soft delete with a later purge is the other option.
- Archiving a project (the legacy `legacy` flag, required before deletion)
  has no screen yet. Default: a root-only switch in the project settings,
  with featured curation.
