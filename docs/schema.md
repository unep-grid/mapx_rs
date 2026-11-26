# Database schema

MapX 2.0 uses a clean-break schema (decision-6), designed in the backlog
decision "New core schema (first slice)". The sqlx migrations in
`migrations/` create it; `mapx_core::db::migrator()` runs them. The legacy
inventory is backlog doc-2.

## Tables (first slice)

| Table | Purpose | Legacy source |
|---|---|---|
| `users` | Accounts, `email` unique (citext) | `mx_users` |
| `projects` | Projects, i18n `title` / `description` objects | `mx_projects` |
| `project_members` | `(project, user)` with the highest `project_role` | `mx_projects.admins/publishers/members` |
| `project_contacts` | Contact persons of a project | `mx_projects.contacts` |
| `project_external_views` | Views shown in a project they do not belong to, ordered | `mx_projects.views_external` |
| `themes` | Map colour themes | `mx_themes` |
| `sources` | Stable source id and type | `mx_sources` (latest version) |
| `source_versions` | Every version of a source (`id` = legacy `pid`) | `mx_sources` rows |
| `source_version_editors` | Users allowed to edit a source version | numeric ids in `mx_sources.editors` |
| `views` | Stable view id and type | `mx_views` (latest version) |
| `view_versions` | Every version of a view (`id` = legacy `pid`) | `mx_views` rows |
| `view_version_editors` | Users allowed to edit a view version | numeric ids in `mx_views.editors` |
| `translations` | `(id, language, value)` | `mx_dict_translate` columns unpivoted |
| `countries` | Country boundaries, `geometry(MultiPolygon, 4326)` | `mx_countries` |
| `gemet_terms` | GEMET thesaurus terms | `mx_gemet` |
| `config` | Key / JSON settings | `mx_config` |
| `layers.<source id>` | Data of one source, columns and geometry type as in legacy | the 689 `mx_*` data tables |

Views `sources_current` and `views_current` return the latest version of each
item (highest version id), like the legacy `mx_*_latest` views.

## Legacy to new mapping

- **Foreign keys everywhere.** Legacy had none. The importer keeps a reference
  when its target exists and otherwise stores `NULL` (or drops the link row)
  and counts it as `issue <table>.<column>_dangling` in the report.
- **Users.** `email`, validation and hidden flags with dates (legacy
  timestamps without time zone are read as UTC), `language` and
  `preferences` from `data.user`. Not imported: `key` (the legacy login
  secret; it is not even declared in the importer's foreign table and will be
  replaced by hashed tokens), `username`, `data.user.cache` (UI cache) and
  `data.admin.roles` (role cache derived from projects).
- **Roles.** `admins`, `publishers`, `members` (mixed number / string ids)
  become one `project_members` row per user with the highest role.
  `readers` / `editors` of sources and views become `readers` and
  `editor_groups` (domain `access_groups`: `public`, `members`, `publishers`,
  `admins`, `self`) plus `*_version_editors` rows for user ids. The obsolete
  `target` arrays are not imported.
- **Versions.** Legacy `pid` becomes the version id; the legacy `id` repeated
  across versions becomes the stable `sources.id` / `views.id`.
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
export MAPX_LEGACY_DATABASE_URL=postgres://user:pw@127.0.0.1:5460/mapx_legacy
export MAPX_DATABASE_URL=postgres://user:pw@127.0.0.1:5460/mapx
cargo run -p mapx-importer --release
```

- **Bridge.** The importer's own migrations (`crates/importer/migrations`)
  add a `postgres_fdw` server and typed foreign tables (`legacy.mx_*`) for
  the columns it reads. All legacy reads are typed sqlx queries on those
  tables. The server options and user mapping are set for the run only and
  removed at the end; the legacy session is read-only. When both URLs share
  host and port, the target server reaches the legacy database through its
  local socket; `--legacy-fdw-host` / `--legacy-fdw-port` override that.
  Running it needs a role allowed to create extensions and foreign servers.
- **Dynamic names.** The 689 data tables are copied server-side by
  `importer.copy_layer()`: identifiers are quoted with `format('%I')` and
  checked against the catalog. No SQL is built from strings in Rust.
- **Idempotency.** Truncate and reload: core tables in one transaction
  (`TRUNCATE ... RESTART IDENTITY`, legacy ids kept, identity sequences reset
  after the import), each data layer dropped and recopied in its own
  transaction, stale layers pruned. A second run yields the same state; the
  integration test checks it. Upserts were rejected: they would keep rows
  deleted in legacy and need per-table diff logic.
- **Safety.** Refuses a target equal to the legacy database or commented
  `mapx legacy scratch`; one import at a time per target (advisory lock).
- **Report.** One line per table: expected (normalised legacy) rows,
  imported rows, skipped legacy rows, checksum verdict (SHA-256 of the
  normalised legacy rows vs the rows read back after commit; per-layer MD5 of
  row texts on both sides). Then layer and SRID counts, tables not imported,
  `issue` counters (dangling references, converted or preserved JSON values),
  and `import exit=<code>`: 0 all match, 1 validation failure, 2 error.
  Counts only: no value is ever printed.
- **Tests.** `cargo test -p mapx-importer` imports the light dump twice into
  the scratch database `mapx_import_test` (recreated by the test) when the dev
  stack runs with `mapx_legacy` restored, and prints why it skips otherwise.

## Compile-time query checks

Queries are checked by sqlx macros. The gate builds offline
(`SQLX_OFFLINE=true` in `.cargo/config.toml`) from the committed `.sqlx/`
cache. After changing a query or a migration, refresh it against a migrated
database (for instance `mapx_import_test` after a test run):

```sh
DATABASE_URL=postgres://user:pw@127.0.0.1:5460/mapx_import_test \
  cargo sqlx prepare --workspace -- --all-targets
```
