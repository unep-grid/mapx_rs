# Decisions

Technical choices of MapX 2.0, newest last. A decision is changed by adding
a new one that supersedes it; superseded entries stay for the record.
Open work lives in [`TODO.md`](../TODO.md).

## D-1 — Vertical slices delivery strategy

Accepted 2026-11-26.

**Context.** The draft hesitated between UI-first (mockup) and API-first (accessmod_rs style). API-first shows nothing for a long time; UI-first risks rework on mocked data.

**Decision.** Foundations first (stack, gate, importer), then one feature per slice: OpenAPI contract, Rust endpoint + tests, React screen, e2e test, checked against legacy doc and stack.

**Alternatives.** API first; UI mockup first.

## D-2 — React + TypeScript + shadcn/ui frontend

Accepted 2026-11-26.

**Context.** MapX 2.0 needs a modern component library close to shadcn/ui, without legacy helpers (el(), templates, jQuery). Hand-over must be easy.

**Decision.** React, TypeScript, Vite, shadcn/ui (Radix + Tailwind), MapLibre GL, lucide icons. One components library composes every screen.

**Alternatives.** Svelte 5 + shadcn-svelte (smaller ecosystem and hiring pool).

## D-3 — Rust API with axum and sqlx

Accepted 2026-11-26.

**Context.** The legacy Node API had SQL built from strings. The new API must be fast, small, stateless and safe by construction.

**Decision.** Rust: axum, tokio, tower, sqlx with typed/compile-checked queries; no string-built SQL. Stateless API to scale horizontally.

**Alternatives.** Actix-web; Diesel/SeaORM.

## D-4 — Mailpit as dev mail catcher

Accepted 2026-11-26.

**Context.** OTP login and notifications need a local mail catcher usable by agents in e2e tests. MailHog is unmaintained.

**Decision.** Mailpit on mail.mapx.rs; e2e tests read OTP codes through its HTTP API.

**Alternatives.** MailHog.

## D-5 — Licence GPL-3.0-or-later

Accepted 2026-11-26.

**Context.** MapX is GPL; the port must be auditable for licence compliance (UN context).

**Decision.** Keep GPL-3.0-or-later. Dependencies checked by cargo deny and an npm licence check in the gate.

**Alternatives.** MIT.

## D-6 — Clean-break schema with importer

Accepted 2026-11-26.

**Context.** Legacy DB dump and user data must load into the new stack; the legacy schema carries drift and security debt.

**Decision.** New schema designed for MapX 2.0; an idempotent importer reads a legacy pg_dump and user_data and produces a validation report. Redis is dropped.

**Alternatives.** Reuse the legacy schema as-is.

## D-7 — GeoServer as optional OGC sidecar

Accepted 2026-11-26.

**Context.** External services depend on OGC endpoints, but MapX itself does not need GeoServer.

**Decision.** The API serves everything itself (vector tiles from PostGIS, queries, downloads). It periodically publishes selected views to a GeoServer sidecar for OGC compliance. MapX never depends on it.

**Alternatives.** Drop GeoServer; keep it on the critical path.

## D-8 — Data grid: TanStack Table + TanStack Virtual (supersedes Tabulator for editing)

Accepted 2026-11-26; amended 2026-11-30.

**Context.** Handsontable (attribute table, source preview, joins, vector edit) is commercial in recent versions. Tabulator was initially chosen for read-only attribute tables (`AttributeTable.tsx`), while `@glideapps/glide-data-grid` failed React 19 / `npm audit` (`minimatch` via `@linaria/react`) / licence (`react-easy-swipe`) checks.

**Decision.** Use `@tanstack/react-table` + `@tanstack/react-virtual` (MIT, React 19 native, DOM-accessible, zero audit issues) for the multi-user source attribute table editor, and converge read-only attribute tables onto the same component over time.

**Alternatives.** Handsontable (incompatible licence); Glide Data Grid (pre-release React 19, audit/licence debt); Tabulator (imperative DOM, not idiomatic React for live multi-user cell patches).

## D-9 — ECharts for charts, d3 for bespoke visuals

Accepted 2026-11-26.

**Context.** Highcharts is commercial.

**Decision.** ECharts for standard charts (dashboards, widgets); d3 only for bespoke visuals.

**Alternatives.** Highcharts; Chart.js.

## D-10 — SeaweedFS as local S3-compatible store

Accepted 2026-11-26.

**Context.** PLAN.md open question: the dev stack needs an S3-compatible store for user files and large uploads (user_data migration, TASK-8). Licence and maintenance must be checked. MinIO community edition moved to source-only/maintenance mode in 2025 and is AGPL; Garage is AGPL and smaller; RustFS is young.

**Decision.** Default: SeaweedFS (Apache-2.0, active weekly releases, multi-arch images) in single-node mode with its S3 gateway, dev stack only. Production S3 stays a deployment choice; code talks plain S3 API only.

**Consequences.** No vendor-specific API in the product. Swappable for any S3-compatible store by changing endpoint and credentials.

**Alternatives.** MinIO (AGPL, community maintenance mode), Garage (AGPL), RustFS (Apache-2.0, young), versitygw (Apache-2.0, POSIX gateway).

## D-11 — PostgreSQL 18 with PostGIS built from the official postgres image

Accepted 2026-11-26.

**Context.** postgis/postgis publishes amd64 images only; agents and devs run on arm64 Macs. Emulation is slow and fragile.

**Decision.** Default: build docker/db from postgres:18 (Debian trixie) plus the PGDG postgresql-18-postgis-3 package. PostgreSQL 18 is the current stable major; the legacy dump (PG 16) is imported by the importer, not restored as-is.

**Consequences.** Multi-arch, one small Dockerfile to maintain. Major upgrades are a one-line change plus a dump/restore.

**Alternatives.** postgis/postgis (amd64 only), third-party multi-arch PostGIS images, PostgreSQL 16 to match legacy.

## D-12 — rust-s3 as S3 client, user-data key layout

Accepted 2026-11-26.

**Context.** 

TASK-8 needs an S3 client in Rust for the user_data migration (and later the API). Constraints: licence and advisories must pass cargo deny (deny.toml), small footprint, release at least two weeks old, plain S3 API (decision-10).

Tried first: object_store 0.14.2 (Apache Arrow). Its aws feature forces reqwest/rustls, which pulls webpki-root-certs (CDLA-Permissive-2.0, not in the allowlist) and aws-lc-rs; and its core dependencies chrono and humantime are flagged unmaintained by RustSec, so cargo deny fails. Changing the licence allowlist or ignoring advisories is a policy change left to the maintainer.

**Decision.** 

Default applied: rust-s3 0.38.0 (MIT, released 2026-10-04), default features off, feature with-tokio only (reqwest 0.12 without TLS). cargo deny passes. Separate binary crate crates/files (mapx-files) so it does not collide with crates/importer.

Key layout: bucket mapx, path-style, legacy files at user-data/<legacy user id>/<md5> (same tail as the legacy /userdata/<user id>/<md5> URL). Objects carry x-amz-meta-sha256 and x-amz-meta-md5; ETag (MD5 of single-part upload) is checked after upload. docs/storage.md.

**Consequences.** No TLS backend in the client. Production TLS is terminated by Kubernetes ingress (Traefik + Let's Encrypt), so an in-cluster S3 reached over HTTP needs none. Only an external HTTPS S3 provider would require a TLS feature (rustls + root store), to be cleared with cargo deny. rust-s3 has a single main maintainer and pulls sysinfo; swapping the client only touches crates/files/src/store.rs.

**Alternatives.** object_store 0.14 (fails cargo deny as above; no bucket API). aws-sdk-s3 (heavy, aws-lc-sys by default). Hand-written SigV4 over reqwest (small, but own signing code to audit).

## D-13 — New core schema (first slice)

Accepted 2026-11-26.

**Context.** Legacy MapX has no foreign keys, JSONB role arrays with mixed number/string ids, versioned sources/views (pid PK + repeated id), multi-shape JSON fields and 689 dynamically named data tables (docs/legacy-schema.md). decision-6 requires a clean-break schema loaded by an idempotent importer with a validation report.

**Decision.** 

Default applied (TASK-7), see docs/schema.md:
- Relational core with foreign keys: users (email citext unique, legacy key not imported), projects, project_members (one row per user, highest role, enum project_role), project_contacts, project_external_views, themes, translations (id, language, value), countries, gemet_terms, config.
- Versioned items: sources/views hold the stable id and the type of the latest supported version; source_versions/view_versions keep every legacy row with its own type (version id = legacy pid); unsupported versions quarantined by pid in importer.quarantine. readers/editor_groups as an access_groups domain; user grants in *_version_readers and *_version_editors (ids given as numbers or strings); sources_current/views_current views.
- Email collisions under citext: import refused by default; --merge-email-collisions keeps the lowest id and remaps memberships, grants and authorship.
- View/source payloads stay JSONB with exact numbers; multi-shape fields get one shape; unexpected values move under data._legacy instead of being dropped.
- Data tables go to schema layers, names, column types and SRID unchanged; SRID-0 tables reported, not transformed.
- Importer bridge: postgres_fdw server + typed foreign tables (legacy.mx_*) in importer-owned migrations; all reads and writes are typed sqlx queries; dynamic data tables copied server-side by a PL/pgSQL function with format(%I) and catalog checks.
- Safety: target must carry the comment 'mapx import target'; bridge and direct legacy connection proven to reach the same database; stale credentials dropped at start; TLS options forwarded; errors show step + SQLSTATE only.
- Idempotency by truncate-and-reload: core in one transaction (batched UNNEST inserts), each layer in its own transaction, stale layers pruned. Each run recorded in importer.import_runs (ok/failed).
- Validation by independent reconciliation: importer.expected (SQL over the legacy foreign tables and catalog) vs importer.actual (target), 21 checks; differences must match an accepted exclusion with a reason, else the run fails. Layers compared in 256 row-hash buckets.

**Consequences.** 

+ FK integrity and normalised roles and grants from day one; typed queries everywhere; exact legacy ids kept (pid, user ids) so links and URLs survive.
+ Re-running converges to the same state; every legacy key is either imported or excluded with a reason.
- The target must allow postgres_fdw (superuser or equivalent during import); credentials live in a user mapping only during a run. Production needs a dedicated read-only legacy role (follow-up).
- Truncate-and-reload is only valid before cutover; core and layers commit separately, so a staging-then-switch import is needed for prod (M7 rehearsal).
- Legacy DB logic (triggers, cdb_*bins, mx_encrypt, mx_getgeojsonquery, tilebbox) is not ported; user key, username, UI caches and obsolete target arrays are dropped.

**Alternatives.** 

- Reuse the legacy schema (rejected by decision-6).
- Upsert by legacy id: keeps rows deleted in legacy, needs per-table diff logic.
- Read legacy through a second sqlx pool: query macros check one schema per build; would need string-built SQL for 689 tables.
- dblink or COPY through Rust: string-built SQL or no typed reads.
- JSONB role arrays kept as-is: no FK, mixed id types.

## D-14 — MapX style ported as a local TypeScript module; basemap from the MapX asset store

Accepted 2026-11-26. Supersedes the earlier D-14 "Protomaps PMTiles basemap,
self-hosted, token-driven style", which invented a style and served a local
extract.

**Context.** MapX already has its cartography: `mapx-style`
(`@unep-grid/mapx-style`, MIT, UNEP/GRID-Geneva) carries the 8 built-in
themes (classic, color, tree, water × light, dark) with the interface tokens
(`mx_ui_*`) and map tokens, the MapLibre style (71 layers, UN Geospatial
boundaries and mask, label languages), and the fonts. The world PMTiles
(`layers/protomaps_basemap__v0`, `mapx_borders__v2`, `bathymetry__v0`), glyphs
and sprites are published on the MapX HCP store and read through the MapX
API proxy `/s3/*`, which adds the HCP public header
`Authorization: AWS all_users:`. The npm package targets MapLibre 5 and loads
the RTL text plugin from unpkg, which MapLibre 6 no longer needs.

**Decision.** Port mapx-style to `web/src/mapx-style/` as strict TypeScript,
adapted to MapLibre 6 (no RTL plugin, own pmtiles protocol registration,
globe projection). Ported files keep the MIT licence and a provenance line;
the style and theme JSON are reused as data. The theme JSONs are the single
source of the interface colours (`--mx_ui_*`) and the map colours. The app
reads map assets from `VITE_MAPX_ASSET_BASE_URL`, `https://api.mapx.org/s3`
for now; since 2026-11-27 the MapX 2.0 API exposes the same read-only
`/s3/*` proxy (prefixes `style`, `layers`, `masks`, `maps`) to the MapX HCP
store, and the Docker stack uses it.
The dev S3 store (D-10) holds user and app data only, never the basemap.

**Consequences.** One source for themes and cartography, shared with the
MapX style repository; fixes made here should go upstream. Contours and
terrain wait for a DEM decision. Outside the stack the default
base is still api.mapx.org.

**Alternatives.** The npm package as a dependency (MapLibre 5, untyped,
unpkg fetch); our own token-driven style (rejected: not MapX, not UN
compliant); a local planet extract (rejected: data does not belong in the
app or the user-data store).

## D-15 — The design boards are the source of truth for the interface

Accepted 2026-11-26.

**Context.** The first M2 shell followed generic shadcn/ui defaults and drew
its own palette; it did not read as MapX.

**Decision.** `_design_ref/mapx_contact_01…08` define the interface grammar:
colour tokens (from mapx-style themes), Noto Sans with one weight (400) and
the measured size scale, soft borderless cards (radius 10, shadow
`0 0 14px var(--mx_ui_shadow)`, padding 5), circle map controls in a
2-column group, 40 px panel handles, the 470 px side panel (project title,
login and language, three tabs, filter bar, view list), notification bell,
feature popup and attribution line. Radix primitives stay for accessibility
(D-2); their look follows the boards. Icons: lucide, mapped to the board's
metaphors. Every UI change is checked by a screenshot against the boards.

**Consequences.** Less freedom for new visual ideas; details can improve on
legacy, the grammar cannot drift.

## D-16 — Roles as in legacy MapX; root from the configuration; hidden private projects

Accepted 2026-11-27.

**Context.** Legacy MapX computes roles per request: root (user ids in the
server settings) is admin of every project; admin includes publisher,
publisher includes member; a non-member of a public project is a guest.

**Decision.** The same rules (`crates/api/src/authz.rs`). Root comes from
the configuration, as in legacy: `MAPX_ROOT_IDS`, user ids as the legacy
Helm value `rootModeMembers` gives them (`[1,17,55]`, or `1,17,55`), so an
operator removes a root with a config change and a restart, without
touching the database (user's choice, 2026-11-27). Ids, not addresses: an
id never changes, an address can (user's choice). The importer keeps the
legacy user ids, so the legacy values carry over. A malformed value stops
the API at start. One
function gives the caller's role in a project and one guard (`require`)
checks it on every project route. Without a role the project does not
exist for the caller: 404 `not_found`, the same answer as a missing
project, so private projects are not revealed; a visible project with too
low a role answers 401 `sign_in_required` (anonymous) or 403 `forbidden`.
Inactive projects are visible to root only.

**Consequences.** The role is computed per request, so removing an id
takes effect on open sessions as soon as the API restarts; a root keeps
the role through an address change. Nothing about root is stored. The dev
stack seeds its accounts with fixed ids (910001–910004, clear of the
fixture profiles 900001–900005) so its
configuration can name the dev root. The `users.is_root` column of migration 20261127000003,
dropped by 20261127000004, was never released: no running API reads it. (The
comment of 20261127000004 names `MAPX_ROOT_EMAILS`, the first form of this
setting; applied migrations are not edited.)
Project creators (`projectCreators`) and developers (`devMembers`), the
other legacy global groups, come the same way with the items that use them.

## D-17 — Invitations: a mailed link, accepted by a signed-in owner of the address

**Context.** Legacy MapX invites an address with an encrypted link
(`auto_register`) that, once opened, creates the account if needed, signs
the visitor in and adds them as a member: the link alone is a credential,
valid as long as the server key, forwarded mails included.

**Decision.** An admin invites an address; the API stores an invitation
(the link token as a SHA-256 digest, 14 days of validity) and mails a link
to the app, `?project=<id>&invitation=<token>`. Opening it shows the
project and the invited address; accepting needs a session of that address
(the usual email code, which creates the account at its first sign-in) and
adds the account as a member. The link is used once and never signs anyone
in by itself.

**Consequences.** One more step for the invitee (the code mail) and no
credential in mailboxes or browser histories; a forwarded invitation is
useless to another address. Invitations are a table
(`project_invitations`), so pending ones can be listed and cancelled later.

## D-18 — The public search keeps the legacy index for aggregators

**Context.** MapX users and aggregators query the catalog straight from
Meilisearch (legacy search host and search-only key, "Get search API key
and configuration"). Our first index had our own field names and was
reachable only through the API.

**Decision.** The indexes keep the legacy names (`views_<lang>`) and the
legacy document fields (`view_id`, `view_title`, `source_keywords_m49`,
`range_start_at_year`…); a search-only key on `views_*` is created by the
API and given with the host by `GET /api/search/config`; the public host
lets through searches and health only. The catalog tab still goes through
`GET /api/search/views`, which confirms every hit in the database.

**Consequences.** Aggregators keep working with a new host and key. Field
names follow legacy, not our schema; adding fields is safe, renaming them
breaks clients. Keys, settings and documents stay private behind Traefik,
on top of Meilisearch's own key permissions.

## D-19 — Projections: pilot parked on a branch

**Context.** The UN asks for Equal Earth; polar views and vectors to the
poles are long-standing requests; the director wants projversor's camera
everywhere. A pilot (2026-11-28) ported the birkskyum Equal Earth MapLibre
fork to 6.18 and built the projection module, the project setting, the
projection menu (LTR / RTL) and an Equal Earth origin drag (point under the
pointer ≤ 1 px, mouse and touch). It is kept whole on branch
`pilot/projections` (317682d): patches, rebuild script, tests.

**Decision.** Parked; `main` stays on upstream MapLibre (mercator, globe).
Authoring, stories and tools come first.

**Lessons for the next attempt.**
- Equal Earth only reads well when the whole world is visible: switch to
  globe or Mercator as soon as it no longer fits (about zoom 1.5–2), not at
  6–7 as the fork does; zoomed in, it shears the map.
- No terrain, hillshade or pitch in Equal Earth (broken geometry, lost
  labels); relief only after the switch.
- Fork limits: artefacts at an oblique origin, labels lost to collision boxes
  on the wrong hemisphere, a world-copy slice after an origin drag; two
  patches to carry on every MapLibre release.
- Restart when upstream MapLibre offers shader projections. Until then a
  static Equal Earth world map (export, static pages) meets the UN ask
  without a fork. The vision holds: one Earth, any lens, polar and Zarr
  fields (zartigl) included.

## D-20 — Hosted files: object store, immutable keys, byte ranges through the API

Accepted 2026-12-02.

**Context.** The go/no-go block (TODO items 3–8) needs hosted data: PMTiles
and COG uploaded per user or project, as vector sources are, without an OGC
server. Legacy had no hosted rasters or PMTiles (only labels in its source
picker), so no legacy data shape binds us.

**Decision.** Hosted files are sources (`pmtiles`, `cog` types) with the
readers, editors and project of vector sources. The file lives in the
object store (D-10, `rust-s3` as D-12) under `sources/<source id>/<sha256>.<ext>`,
never rewritten. The upload pipeline stays one: a hosted extension skips
GDAL, its header is checked in Rust, it is stored, then one transaction
makes the source. The map reads a hosted file only through the API, view by
view (the access rule of tiles), one byte range of at most 16 MiB per
request; no store URL or presigned link is exposed. Rendering is done by the
browser (pmtiles, geotiff in a worker).

**Consequences.** Access stays the one of views and sources; a CDN or
presigned URLs can come later for public views. Byte ranges are held in
memory by the API (bounded). Each read costs one store request: cached by
`ETag` in the browser. Unused objects (a source deleted, or a store write
whose answer was lost before a crash) are removed with source management
(TODO item 12), by key prefixes without a source. A long hash or store keeps
its import alive (a heartbeat) and is bounded by the upload timeout.

**Alternatives.** Presigned store URLs (no per-request access check, the
store exposed); serving tiles from the API (server CPU, a cache to run);
GDAL for PMTiles (not needed to read a header).

## D-21 — Hosted rasters: COG in Web Mercator tiles, coloured in the browser

Accepted 2026-12-02.

**Context.** Hosted raster views (`vr`, TODO item 5) must show uploaded
GeoTIFFs with a style the user edits (band, domain, palette), without a
tile server, and without blocking the page (the reason MapX left R).

**Decision.** The upload converts every GeoTIFF to a COG tiled as
`GoogleMapsCompatible` (GDAL `-of COG`): its overviews match the map's
zooms. The browser reads it through the file route of D-20 with `geotiff`
in two workers, behind a MapLibre `cog://` protocol whose URL carries the
style; palettes and ramps come from `@fxi/zartigl` (`rampBytes`), shared
with zartigl views. The style is stored on the view, checked by the API.

**Consequences.** A restyle redraws tiles in the browser at no server
cost; the opacity alone keeps them. The source is reprojected once, at
upload (a raster in another projection is stored in Web Mercator). Tiles
are coloured on the CPU of the workers: fine at 256 px; a GPU colouring
(zartigl) can replace it later without changing the stored style.

**Alternatives.** Server tiles (TiTiler-like: a service to run, CPU per
restyle); keeping the uploaded file as is (no overview of the map's zooms,
many small reads, any projection); GDAL in the browser (WASM, heavy).

## D-24 — One search browser, one source picker

Accepted 2026-12-07.

**Context.** Sources were picked through two components and two routes that
did almost the same: the toolbox dialog (`GET /projects/{id}/sources`) and a
`SearchSelect` wired by hand in each section of the view editor (`GET
.../edit/sources`). Both returned `{id, title}` only: homonyms could not be
told apart, and nothing filtered the thousands of sources of a production
project. Legacy was converting its selects to one source browser (search,
filters, preview). PMTiles and COG sources add types to choose among.

**Decision.** Three levels, each one component of the library, shown in
`/gallery`:

- `SearchSelect`: a short local list (attributes of a source, countries);
- `SearchBrowser`: the generic search engine (text, filters, sort, preview,
  rich rows, pages), opened in its own window by `PickerField`, which shows
  the choice as chips. It knows no entity: a resolver gives it the search,
  the filters and the rows (sources first; users and attributes follow);
- `SourcePicker`: the only way to pick a source, configured by its caller
  (accepted types, geometry, read or edit, excluded ids), never restyled.

One route feeds it: `GET /projects/{id}/sources/search` (module
`source_search`; `mapx_sources_matched` holds the rule of what a caller may
pick). It describes a source from the catalogue (declared geometry, planner
estimates), never by reading its layer. Projects keep their own picker.

**Consequences.** A change of the source picker shows wherever a source is
picked. The two former routes go once their callers have moved. A geometry
column without a declared kind is `unknown`: the precise kinds still come
from `.../edit/sources/{source}` once the source is chosen. Row counts are
estimates, null before a first analyze.

**Alternatives.** Enriching the dropdown of `SearchSelect` (no room for
filters, preview or pages); one browser per entity (the duplication this
decision removes).
