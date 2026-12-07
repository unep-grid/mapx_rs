# Database schema

MapX 2.0 uses a clean-break schema (D-6), designed in D-13
"New core schema (first slice)" ([decisions](decisions.md)). The sqlx migrations in
`migrations/` create it; `mapx_core::db::migrator()` runs them. The legacy
inventory is [legacy-schema.md](legacy-schema.md).

## Tables (first slice)

| Table | Purpose | Legacy source |
|---|---|---|
| `users` | Accounts, `email` unique (citext) | `mx_users` |
| `projects` | Projects, i18n `title` / `description` objects | `mx_projects` |
| `project_members` | `(project, user)` with the highest `project_role` | `mx_projects.admins/publishers/members` |
| `project_contacts` | Contact persons of a project | `mx_projects.contacts` |
| `project_external_views` | Views shown in a project they do not belong to, ordered | `mx_projects.views_external` |
| `themes` | Map colour themes | `mx_themes` |
| `sources` | Stable source id and current type | `mx_sources` (latest supported version) |
| `source_versions` | Every version of a source with its own type (`id` = legacy `pid`) | `mx_sources` rows |
| `source_version_readers` / `_editors` | Users granted read / edit on a source version | user ids in `mx_sources.readers` / `editors` |
| `views` | Stable view id and current type | `mx_views` (latest supported version) |
| `view_versions` | Every version of a view with its own type (`id` = legacy `pid`) | `mx_views` rows |
| `view_version_readers` / `_editors` | Users granted read / edit on a view version | user ids in `mx_views.readers` / `editors` |
| `translations` | `(id, language, value)` | `mx_dict_translate` columns unpivoted |
| `countries` | Country boundaries, `geometry(MultiPolygon, 4326)` | `mx_countries` |
| `gemet_terms` | GEMET thesaurus terms | `mx_gemet` |
| `config` | Key / JSON settings | `mx_config` |
| `layers.<source id>` | Data of one source, columns and geometry type as in legacy | the 689 `mx_*` data tables |

Views `sources_current` and `views_current` return the latest version of each
item (highest version id), like the legacy `mx_*_latest` views.

## Legacy to new mapping

- **Foreign keys everywhere.** Legacy had none. The importer keeps a reference
  when its target exists and otherwise stores `NULL` (or drops the link row);
  each case is an accepted exclusion counted in the report.
- **Users.** `email`, validation and hidden flags with dates (legacy
  timestamps without time zone are read as UTC), `language` and
  `preferences` from `data.user`. Not imported: `key` (the legacy login
  secret; it is not even declared in the importer's foreign table and will be
  replaced by hashed tokens), `username`, `data.user.cache` (UI cache) and
  `data.admin.roles` (role cache derived from projects).
- **Email collisions.** `users.email` is citext unique. Before any write the
  importer counts legacy emails that collide under citext. By default it
  refuses to import when there is any collision (count only).
  `--merge-email-collisions` keeps the lowest id of each group and remaps
  memberships, contacts, grants and authorship (creator, editor, last editor)
  of the merged ids to it; merged accounts and remapped references are
  reported as counts. The light dump has no collision.
- **Roles.** `admins`, `publishers`, `members` (mixed number / string ids)
  become one `project_members` row per user with the highest role.
  `readers` / `editors` of sources and views become `readers` and
  `editor_groups` (domain `access_groups`: `public`, `members`, `publishers`,
  `admins`, `self`) plus `*_version_readers` / `*_version_editors` rows for
  user ids, given as JSON numbers or digit strings. The obsolete `target`
  arrays are not imported.
- **Versions.** Legacy `pid` becomes the version id and each version keeps its
  legacy type; the legacy `id` repeated across versions becomes the stable
  `sources.id` / `views.id`, whose type is the type of the latest supported
  version. A version with an unsupported type is quarantined: listed by pid in
  `importer.quarantine` and counted, the rest of the history is imported.
- **JSON documents** (`source_versions.data`, `view_versions.data`) stay
  JSONB; numbers are kept exactly. Multi-shape fields get one shape:
  `abstract` and `style` are objects (`[]` → `{}`); `classes`, `collections`,
  `projects` are string arrays (`"a"` → `["a"]`, `""` → `[]`);
  `source.allowDownload` is a boolean (`{}` → `false`); `attribute.type` and
  source `md5` are strings or absent (`{}` → absent). Any other unexpected
  value is moved under `data._legacy["<path>"]`, never dropped.
- **Projects.** `themes text[]` is renamed `topics`; `theme` becomes
  `theme_ref` without foreign key (it names built-in themes too); `alias` is
  indexed, not unique (the legacy data has duplicates).
- **Data layers** keep their legacy name, column types, geometry type and
  SRID (no transformation; SRID-0 tables are reported), a primary key when the
  legacy table had a single-column one, and a GiST index per geometry column.
  The legacy `gid` default sequence is not recreated yet.

## View shape

A view as the app reads it is one row of `views_current` (the latest version
of a view) as JSON. The web type `View` (`web/src/views/types.ts`) mirrors it:
column names become camelCase fields, the `data` document keeps its keys.
bigint columns travel as decimal strings, since ids may exceed
`Number.MAX_SAFE_INTEGER`. `web/src/views/types.test.ts` reads both tables
below and fails when the type and this list differ (docs/views.md).

| Column          | Type                        | Web field      |
| --------------- | --------------------------- | -------------- |
| `view_id`       | text                        | `id`           |
| `id`            | bigint (version id), decimal string | `versionId` |
| `type`          | `vt`, `rt`, `sm`, `cc`, `vp`, `vr` or `vz` | `type` |
| `project_id`    | text, nullable              | `projectId`    |
| `editor_id`     | bigint, nullable, decimal string | `editorId` |
| `modified_at`   | timestamptz, nullable       | `modifiedAt`   |
| `readers`       | `access_groups`             | `readers`      |
| `editor_groups` | `access_groups`             | `editorGroups` |
| `data`          | jsonb object                | `data`         |

Keys of the `data` document read so far; other legacy keys stay in the
document untouched until a slice needs them. Any key may be **absent**: the
document can be `{}` (`view_data(null)`), and the importer adds no missing
key. The shapes below hold only when the key exists; "unchecked" keys pass
through the importer as stored. The app decodes every row before use
(`web/src/views/decode.ts`) and never trusts these shapes.

| Key           | Shape                                                    |
| ------------- | -------------------------------------------------------- |
| `title`       | unchecked; meant as i18n object `{ "<language>": "<text>" }` |
| `abstract`    | object (normalised: `[]` → `{}`); values unchecked       |
| `classes`     | string array (normalised)                                |
| `collections` | string array (normalised)                                |
| `projects`    | string array (normalised)                                |
| `style`       | object (normalised: `[]` → `{}`)                         |
| `geometry`    | unchecked; legacy `extent` `{ lng1, lat1, lng2, lat2 }`  |
| `source`      | unchecked, by view type; `allowDownload` boolean         |
| `_legacy`     | unexpected values by path (importer)                     |

## Source search

The view `sources_described` describes the current sources from the
catalogue (titles, tags, file size, declared geometry kind, estimated rows,
fields), `source_uses` counts the views of a project using a source, and
`mapx_sources_matched` returns the sources of a project a caller may read or
edit that a text matches (D-24, docs/views.md). `mapx_source_coverage` counts
the features of a layer on a grid over its box (WGS 84; at most 20 000 rows read, a sample of the pages of a larger layer), for the thumbnail of the picker.

## Not imported (reported with counts)

`mx_patches` (legacy migration bookkeeping), `mx_views_tiles_check` (cache),
`mx_logs`, `mx_ip`, `mx_pycsw_records` (empty in the light dump; analytics and
OGC records are open questions). Legacy DB logic is not ported: triggers
(keywords materialised view sync, update rejection, `date_modified`),
`cdb_*bins` classification, `mx_encrypt` / `mx_decrypt`,
`mx_getgeojsonquery`, `tilebbox`, `mx_try_cast`. Join sources backed by a
legacy DB view are counted, not copied.

## Importer

`mapx-importer` (crate `crates/importer`) loads a legacy database into this
schema and prints a validation report.

```sh
# once, on the target database (never on the legacy one)
psql -c "comment on database mapx is 'mapx import target'"
export MAPX_LEGACY_DATABASE_URL=postgres://user:pw@127.0.0.1:5460/mapx_legacy
export MAPX_DATABASE_URL=postgres://user:pw@127.0.0.1:5460/mapx
cargo run -p mapx-importer --release
```

- **Target marker.** The importer refuses a target database whose comment is
  not `mapx import target`, before any migration or truncation, and a target
  equal to the legacy database. One import at a time per target (advisory
  lock).
- **Bridge.** The importer's own migrations (`crates/importer/migrations`)
  add a `postgres_fdw` server and typed foreign tables (`legacy.mx_*`) for
  the columns it reads. All legacy reads are typed sqlx queries on those
  tables. A stale user mapping is dropped at start; the server options and
  user mapping are set for the run only and removed at the end; the legacy
  session is read-only. When both URLs share host and port, the target server
  reaches the legacy database through its local socket;
  `--legacy-fdw-host` / `--legacy-fdw-port` override that. The legacy URL may
  carry `sslmode` and `sslrootcert` (a path on the target server), forwarded
  to the bridge; any other URL option is refused.
- **Same database.** Before reading, the importer proves the bridge and the
  direct legacy connection reach the same database: the bridge must see the
  direct connection's session (unique application name) in the same database
  and report the same current database. (`pg_control_system()` cannot be
  read through `postgres_fdw`, which only reads relations.)
- **Roles.** Running it needs a role allowed to create extensions and foreign
  servers on the target. Production needs a dedicated read-only source role
  on the legacy database (follow-up).
- **Dynamic names.** The 689 data tables are copied server-side by
  `importer.copy_layer()`: identifiers are quoted with `format('%I')` and
  checked against the catalog. No SQL is built from strings in Rust.
- **Idempotency.** Truncate and reload: core tables in one transaction
  (batched `UNNEST` inserts, `TRUNCATE ... RESTART IDENTITY`, legacy ids
  kept, identity sequences reset after the import), each data layer dropped
  and recopied in its own transaction, stale layers pruned. A second run
  yields the same state; the integration test checks it. Upserts were
  rejected: they would keep rows deleted in legacy and need per-table diff
  logic.
- **Runs.** Each run is a row of `importer.import_runs` (`running`, then
  `ok` or `failed` with failure count and summary counts); a run left
  `running` is marked `failed` by the next start. Consumers must only use a
  target whose latest run is `ok`.
- **Reconciliation.** `importer.expected` derives, in SQL and straight from
  the legacy foreign tables and catalog, the keys and payload digests of 21
  checks (users, projects, creators, memberships, contacts, external views,
  themes and their references, sources, views, every version with its
  references and grants, translations, countries, GEMET, config, layer
  names); `importer.actual` projects the target the same way. Their full
  join gives the differing keys. A difference is accepted only when the load
  recorded an exclusion for that key with a reason (dangling reference,
  merged account, quarantined version, invalid table name...); anything else
  is unexplained and fails the run. Payloads of version documents are
  compared without the normalised fields. Each layer is compared row by row
  in 256 buckets of row hashes (bounded aggregates, duplicates kept).
- **Report.** Per check: legacy keys, target keys, excluded, unexplained;
  then layer copy and SRID counts, tables not imported, exclusion reasons,
  `issue` counters, and `import exit=<code>`: 0 all reconcile, 1 validation
  failure, 2 error. Counts only: no value or key is ever printed; errors show
  the step and the SQLSTATE, never the server message.
- **Tests.** `cargo test -p mapx-importer` imports the light dump twice into
  the scratch database `mapx_import_test` (recreated and marked by the test)
  when the dev stack runs with `mapx_legacy` restored, then checks versions,
  mixed-id grants and some layers directly in the target. It prints why it
  skips otherwise; the gate sets `MAPX_REQUIRE_FIXTURE=1` when the fixture is
  present, which turns a skip into a failure.

## Known gaps

- **Atomic switch.** Core and layers commit separately and readers could see
  a target mid-import. Import into a staging database and switch only after
  an `ok` run: to design in the M7 prod-scale rehearsal.
- Layer `gid` sequences, `username`, UI caches, legacy view-backed join
  sources, a view → source foreign key and the other multi-shape view fields
  (`views`, `period.*`, `dashboard.modules`, story steps) come in later
  slices.
- The gate cannot check that `.sqlx/` is current without a database.

## Compile-time query checks

Queries are checked by sqlx macros. The gate builds offline
(`SQLX_OFFLINE=true` in `.cargo/config.toml`) from the committed `.sqlx/`
cache. After changing a query or a migration, refresh it against a migrated
database (for instance `mapx_import_test` after a test run):

```sh
DATABASE_URL=postgres://user:pw@127.0.0.1:5460/mapx_import_test \
  SQLX_OFFLINE=false cargo sqlx prepare --workspace -- --all-targets
```
