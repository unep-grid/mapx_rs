---
id: doc-2
title: Legacy DB schema inventory
type: specification
created_date: '2026-11-26T13:10:44Z'
updated_date: '2026-11-26T13:10:44Z'
---
Source: `_legacy_data/mapx_light.dump` (pg_dump 13.10 custom format, 1.0 GB,
database `stage`), restored with `sh scripts/legacy-restore.sh` into the scratch
database `mapx_legacy` of the dev stack (PostgreSQL 18 + PostGIS 3.7), then
summarised with `sh scripts/legacy-inventory.sh <out.md>` (runs only on a
database commented `mapx legacy scratch`). Structure and counts only: no values
and no default, CHECK or index definitions. JSON keys that look like data are
masked; keys in maps of more than 40 keys or seen in fewer than 3 rows are
written `*`. JSON walk limits: 8 levels, first 1000 elements of each array.

## Restore

- 703 / 703 tables restored, 3 views, 1 materialized view, 1.7 GB on disk, ~20 s
  (`pg_restore --no-owner --no-privileges --jobs=4`).
- 3 to 6 errors per run, all from `postgis_tiger_geocoder` (not packaged in the
  new image; its `tiger`/`tiger_data` config data cannot load). Nothing MapX uses.
  These are the only tolerated errors: any other error (e.g. a failed table
  COPY), pg_restore rc>1 or a missing table makes the restore fail.

## Findings for the importer

1. **14 core tables, 689 data tables.** Core: `mx_sources`, `mx_views`,
   `mx_projects`, `mx_users`, `mx_themes`, `mx_config`, `mx_dict_translate`,
   `mx_countries`, `mx_gemet`, `mx_patches`, `mx_views_tiles_check`, and three
   empty ones (`mx_logs`, `mx_ip`, `mx_pycsw_records`). Every other table is the
   data of a source, named after `mx_sources.id`.
2. **No foreign keys at all.** Relations are implicit: `project` varchar ids,
   `editor`/`creator` integer user ids, and JSONB arrays (`readers`, `editors`,
   `admins`, `members`, `publishers`, `contacts`) holding user ids or role
   strings (`mx_views.editors` mixes numbers and strings). The importer must
   validate and report dangling references.
3. **Versioned rows.** `mx_sources` and `mx_views` have `pid` serial PK and a
   repeated `id`; "latest" is resolved by views `mx_sources_latest` /
   `mx_views_latest`. The light dump has one version per id; prod has history.
4. **Data layers**: `gid integer` PK (683/689), geometry `geom` in SRID 4326
   (MultiPoint 309, MultiPolygon 295, MultiLineString 36, generic 39); 9 tables
   with SRID 0 and 2 without geometry. Internal columns `_mx_valid`, `mx_t0`,
   `mx_t1` (time range). Sizes: median 296 kB, p90 5 MB, max 40 MB.
5. **Source types**: vector 691 (687 with a table, 2 orphans), external 173,
   join 32 (`data.join`, one materialised as a DB view), tabular 2.
   View types: vt 539, rt 153, sm (story map) 120, cc (custom code) 20.
   Dashboards live inside views (`data.dashboard.widgets`), stories in
   `data.story.steps[]`.
6. **Polymorphic JSON** to normalise: `views.data.abstract` and `style`
   (array|object), `classes`/`collections`/`projects` (array|string),
   `source.allowDownload` (boolean|object), `attribute.type` (object|string),
   `sources.data.md5` (object|string). Translations are objects keyed by
   language (`en fr es ru zh de bn fa ps ar`).
7. **Source metadata** (`mx_sources.data.meta`): `text` (title, abstract,
   notes, keywords, `attributes.*`, `attributes_alias.*` keyed by column name),
   `access`, `annex`, `contact`, `integrity`, `license`, `origin`, `spatial`,
   `temporal`. Views copy part of it in `data.source.layerInfo`.
8. **Sensitive columns**: `mx_users.email`, `mx_users.key`, `mx_projects`
   `org_contact_*`, `contacts`; DB functions `mx_encrypt`/`mx_decrypt`
   (pgcrypto). Logic in DB to re-implement in Rust or drop: triggers on
   `mx_sources` (keywords matview sync, reject update), `mx_themes`
   (date_modified), classification functions `cdb_*bins`, `mx_getgeojsonquery`,
   `tilebbox`.
9. **Extensions used**: postgis, postgis_topology, pg_trgm, pgcrypto, citext,
   fuzzystrmatch, tablefunc, pg_stat_statements (+ tiger geocoder, unused).

---


## Inventory: Schemas

| schema | tables | views | matviews | size |
|---|---:|---:|---:|---:|
| public | 703 | 3 | 1 | 1650 MB |
| tiger | 0 | 0 | 0 | 0 bytes |
| tiger_data | 0 | 0 | 0 | 0 bytes |
| topology | 0 | 0 | 0 | 0 bytes |

## Inventory: Extensions

`citext` 1.8, `fuzzystrmatch` 1.2, `pg_stat_statements` 1.12, `pg_trgm` 1.6, `pgcrypto` 1.4, `plpgsql` 1.0, `postgis` 3.7.0, `postgis_topology` 3.7.0, `tablefunc` 1.0

## Inventory: Core tables

| table | rows | size | columns | json(b) columns |
|---|---:|---:|---:|---|
| mx_config | 1 | 64 kB | 4 | data |
| mx_countries | 277 | 1536 kB | 9 |  |
| mx_dict_translate | 2279 | 1280 kB | 11 |  |
| mx_gemet | 55730 | 42 MB | 6 |  |
| mx_ip | 0 | 16 kB | 3 |  |
| mx_logs | 0 | 48 kB | 13 | data |
| mx_patches | 56 | 24 kB | 3 |  |
| mx_projects | 23 | 256 kB | 31 | title, description, admins, members, publishers, map_position, countries, views_external, contacts, states_views, map_projection |
| mx_pycsw_records | 0 | 48 kB | 71 |  |
| mx_sources | 898 | 1472 kB | 13 | target, data, readers, editors, services |
| mx_themes | 20 | 152 kB | 12 | colors, description, label |
| mx_users | 91 | 104 kB | 11 | data |
| mx_views | 832 | 13 MB | 10 | target, data, readers, editors |
| mx_views_tiles_check | 144 | 184 kB | 20 |  |

## Inventory: Data layers (source tables)

689 tables named after a source id (`mx_vector_*`, `mx_<iso3>_vector_*`, `mx_<5x5 id>`), ~790419 rows (estimate), 1590 MB in total.

| geometry type | srid | tables |
|---|---:|---:|
| MULTIPOINT | 4326 | 309 |
| MULTIPOLYGON | 4326 | 295 |
| GEOMETRY | 4326 | 39 |
| MULTILINESTRING | 4326 | 36 |
| GEOMETRY | 0 | 9 |

| columns common to layers | tables |
|---|---:|
| gid integer | 689 |
| _mx_valid boolean | 478 |
| geom geometry(MultiPoint,4326) | 295 |
| geom geometry(MultiPolygon,4326) | 287 |
| objectid integer | 122 |
| name character varying | 107 |
| mx_t0 integer | 102 |
| shape_area double precision | 100 |
| country character varying | 98 |
| shape_length double precision | 97 |
| mx_t1 integer | 89 |
| test_boolean boolean | 88 |
| test_date character varying | 86 |
| test_integer integer | 86 |
| test_numeric double precision | 86 |

Size distribution: median 296 kB, p90 5256 kB, max 40 MB; 2 layers without geometry column; 683 layers with a primary key.

## Inventory: Sources, views and projects by type

Rows are versions (`pid` is the PK, `id` the stable identifier).

| table | type | rows | distinct ids | with data table |
|---|---|---:|---:|---:|
| mx_sources | external | 173 | 173 | 0 |
| mx_sources | join | 32 | 32 | 1 |
| mx_sources | tabular | 2 | 2 | 2 |
| mx_sources | vector | 691 | 691 | 687 |
| mx_views | cc | 20 | 20 | |
| mx_views | rt | 153 | 153 | |
| mx_views | sm | 120 | 120 | |
| mx_views | vt | 539 | 539 | |
| mx_projects | | 23 | 23 | |
| mx_users | | 91 | 91 | |

## Inventory: Views, functions, triggers

- view `mx_nye7p_mrfu0_gz2c6_5cyxb_he9p1`
- view `mx_sources_latest`
- materialized view `mx_sources_meta_keywords`
- view `mx_views_latest`
- function `cdb_equalintervalbins(in_array anyarray, breaks integer)`
- function `cdb_headstailsbins(in_array numeric[], breaks integer)`
- function `cdb_jenksbins(in_array numeric[], breaks integer, iterations integer, invert boolean)`
- function `cdb_jenksbinsiteration(in_matrix numeric[], breaks integer, classes integer[], invert boolean, sdam numeric, max_search integer)`
- function `cdb_quantilebins(in_array numeric[], breaks integer)`
- function `jsonb_set_nested(jsonb_data jsonb, path text[], value jsonb)`
- function `mx_bbox_geocode(search text, language text, srid integer)`
- function `mx_decrypt(data text, psw text)`
- function `mx_encrypt(data text, psw text)`
- function `mx_getgeojsonquery(_idview text, _zoom double precision, _bbox text, OUT result text)`
- function `mx_pycsw_records_update_geometry()`
- function `mx_sources_meta_keywords_sync_delete()`
- function `mx_sources_meta_keywords_sync_insert()`
- function `mx_sources_reject_update()`
- function `mx_test(_idsource regclass, OUT result integer)`
- function `mx_theme_date_modified_column()`
- function `mx_try_cast(_in text, INOUT _out anyelement)`
- function `tilebbox(z integer, x integer, y integer, srid integer)`
- trigger `layer_integrity_checks` on `layer`
- trigger `ftsupdate` on `mx_pycsw_records`
- trigger `mx_pycsw_records_update_geometry` on `mx_pycsw_records`
- trigger `mx_sources_meta_keywords_delete_trg` on `mx_sources`
- trigger `mx_sources_meta_keywords_insert_trg` on `mx_sources`
- trigger `mx_sources_reject_update_trg` on `mx_sources`
- trigger `mx_themes_date_modified_trg` on `mx_themes`

## Inventory: Core table columns and keys
Definitions (default expressions, CHECK bodies, index expressions) are not printed: only whether a default exists, constraint kinds with their columns, and index methods with their columns and flags.

### mx_config

| column | type | null | default |
|---|---|---|---|
| pid | integer | not null | yes |
| key | citext |  |  |
| data | jsonb |  |  |
| date_modified | timestamp with time zone |  | yes |

- unique (key)
- PK (pid)
- index btree (key), unique

### mx_countries

| column | type | null | default |
|---|---|---|---|
| gid | bigint | not null |  |
| geom | geometry(MultiPolygon,4326) |  |  |
| adm0_name | character varying |  |  |
| iso3code | character varying |  |  |
| status | character varying |  |  |
| disp_area | character varying |  |  |
| m49_region_code | character varying(7) |  |  |
| m49_subregion_code | character varying(7) |  |  |
| m49_intermediate_region_code | character varying(7) |  |  |

- PK (gid)
- index gist (geom)

### mx_dict_translate

| column | type | null | default |
|---|---|---|---|
| id | character varying(80) | not null |  |
| en | character varying(1500) |  |  |
| fr | character varying(1500) |  |  |
| es | character varying(1500) |  |  |
| ru | character varying(1500) |  |  |
| zh | character varying(1500) |  |  |
| ar | character varying(1500) |  |  |
| fa | character varying(1500) |  |  |
| ps | character varying(1500) |  |  |
| bn | character varying(1500) |  |  |
| de | character varying(1500) |  |  |

- PK (id)

### mx_gemet

| column | type | null | default |
|---|---|---|---|
| id | bigint | not null |  |
| concept | integer |  |  |
| concept_id | integer |  |  |
| language | character varying |  |  |
| definition | text |  |  |
| label | text |  |  |

- PK (id)
- index btree (concept)
- index gin (definition)
- index btree (id)
- index gin (label)

### mx_ip

| column | type | null | default |
|---|---|---|---|
| network | inet |  |  |
| country_iso_code | character varying(2) |  |  |
| country_name | text |  |  |

- no constraints
- index gist (network)

### mx_logs

| column | type | null | default |
|---|---|---|---|
| pid | bigint | not null | yes |
| level | character varying(40) |  |  |
| side | character varying(10) |  |  |
| id_log | character varying(40) |  |  |
| id_user | integer |  |  |
| is_guest | boolean |  |  |
| id_project | character varying(22) |  |  |
| date_modified | timestamp with time zone |  |  |
| data | jsonb |  |  |
| ip_user | inet |  |  |
| is_static | boolean |  |  |
| country_code | character varying(2) |  |  |
| hostname | character varying(253) |  |  |

- PK (pid)
- index btree (country_code)
- index btree (hostname)
- index btree (id_log, expr, date_modified)
- index btree (ip_user)

### mx_patches

| column | type | null | default |
|---|---|---|---|
| pid | integer | not null | yes |
| id_patch | character varying(300) |  |  |
| timestamp | timestamp without time zone |  | yes |

- PK (pid)

### mx_projects

| column | type | null | default |
|---|---|---|---|
| pid | integer | not null | yes |
| id | character varying(40) | not null |  |
| id_old | character varying(3) |  |  |
| title | jsonb |  |  |
| description | jsonb |  |  |
| active | boolean |  |  |
| public | boolean |  | yes |
| admins | jsonb |  |  |
| members | jsonb |  |  |
| publishers | jsonb |  |  |
| map_position | jsonb |  |  |
| countries | jsonb |  |  |
| creator | integer |  |  |
| date_created | timestamp with time zone |  | yes |
| date_modified | timestamp with time zone |  | yes |
| views_external | jsonb |  | yes |
| alias | character varying(40) |  |  |
| allow_join | boolean |  | yes |
| contacts | jsonb |  | yes |
| states_views | jsonb |  | yes |
| map_projection | jsonb |  |  |
| theme | character varying(30) |  |  |
| logo | text |  |  |
| org_name | character varying(100) |  |  |
| org_contact_name | character varying(100) |  |  |
| org_contact_email | character varying(255) |  |  |
| terms_of_use | text |  |  |
| map_boundary_type | text | not null | yes |
| themes | text[] | not null | yes |
| featured_rank | integer |  |  |
| legacy | boolean | not null | yes |

- unique (id)
- PK (pid)
- check (legacy, featured_rank)
- check (featured_rank)
- check (logo)
- check (map_boundary_type)
- check (org_contact_email)
- check (org_contact_name)
- check (org_name)
- check (themes)
- index gin (admins)
- index btree (featured_rank, id), partial
- index btree (id)
- index btree (id), unique
- index btree (id_old)
- index gin (members)
- index gin (publishers)
- index gin (themes)

### mx_pycsw_records

| column | type | null | default |
|---|---|---|---|
| identifier | text | not null |  |
| typename | text | not null |  |
| schema | text | not null |  |
| mdsource | text | not null | yes |
| insert_date | timestamp with time zone | not null | yes |
| xml | text | not null | yes |
| metadata | text | not null |  |
| metadata_type | text | not null | yes |
| anytext | text | not null | yes |
| anytext_tsvector | tsvector |  |  |
| language | text | not null | yes |
| title | text | not null | yes |
| abstract | text | not null | yes |
| edition | text |  |  |
| keywords | text | not null | yes |
| keywordstype | text | not null | yes |
| themes | text |  |  |
| format | text |  |  |
| source | text |  |  |
| date | timestamp with time zone |  |  |
| date_modified | timestamp with time zone |  |  |
| date_revision | timestamp with time zone |  |  |
| date_creation | timestamp with time zone |  |  |
| date_publication | timestamp with time zone |  |  |
| type | text | not null | yes |
| wkt_geometry | text |  |  |
| wkb_geometry | geometry(Geometry,4326) |  |  |
| vert_extent_min | double precision |  |  |
| vert_extent_max | double precision |  |  |
| crs | text |  |  |
| title_alternate | text |  |  |
| securityconstraints | text |  |  |
| parentidentifier | text |  |  |
| topicategory | text |  |  |
| resourcelanguage | text |  |  |
| geodescode | text |  |  |
| denominator | bigint |  |  |
| distancevalue | double precision |  |  |
| distanceuom | text |  |  |
| time_begin | timestamp with time zone |  |  |
| time_end | timestamp with time zone |  |  |
| servicetype | text |  |  |
| servicetypeversion | text |  |  |
| operation | text |  |  |
| couplingtype | text |  |  |
| operateson | text |  |  |
| operatesonidentifier | text |  |  |
| operatesoname | text |  |  |
| degree | text |  |  |
| accessconstraints | text |  |  |
| otherconstraints | text |  |  |
| classification | text |  |  |
| conditionapplyingtoaccessanduse | text |  |  |
| lineage | text |  |  |
| responsiblepartyrole | text |  |  |
| specificationtitle | text |  |  |
| specificationdate | timestamp with time zone |  |  |
| specificationdatetype | text |  |  |
| creator | text |  |  |
| publisher | text |  |  |
| contributor | text |  |  |
| organization | text |  |  |
| platform | text |  |  |
| instrument | text |  |  |
| sensortype | text |  |  |
| cloudcover | double precision |  |  |
| bands | text |  |  |
| illuminationelevationangle | double precision |  |  |
| links | text |  |  |
| contacts | text |  |  |
| relation | text |  |  |

- PK (identifier)
- index gin (anytext_tsvector)
- index btree (date_modified)
- index gist (wkb_geometry)

### mx_sources

| column | type | null | default |
|---|---|---|---|
| id | character varying(50) | not null |  |
| editor | integer |  |  |
| target | jsonb |  |  |
| date_modified | timestamp with time zone |  |  |
| data | jsonb |  |  |
| type | character varying(10) |  |  |
| pid | integer | not null | yes |
| project | character varying(22) |  |  |
| readers | jsonb |  |  |
| editors | jsonb |  |  |
| services | jsonb |  | yes |
| validated | boolean |  | yes |
| global | boolean |  | yes |

- PK (pid)
- index btree (date_modified)
- index btree (editor)
- index gin (editors)
- index btree (global)
- index btree (id)
- index btree (id, pid)
- index btree (project)
- index gin (readers)
- index btree (type)

### mx_themes

| column | type | null | default |
|---|---|---|---|
| pid | integer | not null | yes |
| id | character varying(100) | not null |  |
| id_project | character varying(40) | not null |  |
| creator | integer | not null |  |
| last_editor | integer | not null |  |
| date_modified | timestamp with time zone |  | yes |
| colors | jsonb | not null |  |
| dark | boolean |  | yes |
| tree | boolean |  | yes |
| water | boolean |  | yes |
| description | jsonb |  | yes |
| label | jsonb |  | yes |

- unique (id)
- PK (pid)
- index btree (creator)
- index btree (id)
- index btree (id), unique
- index btree (id_project)
- index btree (dark, tree, water)

### mx_users

| column | type | null | default |
|---|---|---|---|
| id | integer | not null | yes |
| username | citext |  |  |
| email | citext |  |  |
| key | text |  |  |
| validated | boolean |  |  |
| hidden | boolean |  |  |
| date_validated | timestamp without time zone |  |  |
| date_hidden | timestamp without time zone |  |  |
| date_last_visit | timestamp without time zone |  |  |
| data | jsonb |  |  |
| pid | integer | not null | yes |

- unique (email)
- unique (id)
- unique (username)
- PK (pid)
- index btree (email), unique
- index btree (id), unique
- index btree (username), unique

### mx_views

| column | type | null | default |
|---|---|---|---|
| id | character varying(20) | not null |  |
| editor | integer |  |  |
| target | jsonb |  |  |
| date_modified | timestamp with time zone |  |  |
| data | jsonb |  |  |
| type | character varying(10) |  |  |
| pid | integer | not null | yes |
| project | character varying(22) |  |  |
| readers | jsonb |  |  |
| editors | jsonb |  |  |

- PK (pid)
- index gin (expr), partial
- index gin (data)
- index btree (date_modified)
- index btree (editor)
- index gin (editors)
- index btree (id)
- index btree (id, date_modified)
- index gin (expr), partial
- index btree (id, pid)
- index btree (project)
- index gin (readers)
- index btree (expr)
- index btree (expr)
- index btree (expr)
- index btree (target)
- index btree (type)

### mx_views_tiles_check

| column | type | null | default |
|---|---|---|---|
| id_view | character varying(20) | not null |  |
| id_project | character varying(22) |  |  |
| checked_at | timestamp with time zone | not null | yes |
| valid | boolean | not null |  |
| detail | text |  |  |
| tested_url | text |  |  |
| tile_valid | boolean | not null |  |
| tile_http_status | integer |  |  |
| tile_content_type | text |  |  |
| tile_detail | text |  |  |
| tile_tested_url | text |  |  |
| legend_configured | boolean | not null |  |
| legend_valid | boolean |  |  |
| legend_http_status | integer |  |  |
| legend_content_type | text |  |  |
| legend_detail | text |  |  |
| legend_tested_url | text |  |  |
| http_status | integer |  |  |
| content_type | text |  |  |
| notified_at | timestamp with time zone |  |  |

- PK (id_view)
- index btree (id_project)

## Inventory: JSON key paths

Rows: number of rows whose value holds the path. Arrays are written `[]`; keys that look like data are masked (`<email>`, `<number>`, `<mx-id>`, `<uuid>`, `<text>`). A key is written `*` when its object has more than 40 distinct keys (a map keyed by data) or when it occurs in fewer than 3 rows. Traversal limits: 8 levels deep, first 1000 elements of each array; deeper or later content is not listed.

### mx_config.data (jsonb)

| path | rows | types |
|---|---:|---|
| `[]` | 1 | object |
| `[].*` | 1 | object |
| `[].*.*` | 1 | string |

### mx_logs.data (jsonb)

| path | rows | types |
|---|---:|---|
| (empty) | 0 | |

### mx_projects.title (jsonb)

| path | rows | types |
|---|---:|---|
| `.ar` | 5 | string |
| `.bn` | 22 | string |
| `.de` | 22 | string |
| `.en` | 23 | string |
| `.es` | 22 | string |
| `.fa` | 22 | string |
| `.fr` | 22 | string |
| `.ps` | 22 | string |
| `.ru` | 22 | string |
| `.zh` | 22 | string |

### mx_projects.description (jsonb)

| path | rows | types |
|---|---:|---|
| `.ar` | 5 | string |
| `.bn` | 22 | string |
| `.de` | 22 | string |
| `.en` | 23 | string |
| `.es` | 22 | string |
| `.fa` | 22 | string |
| `.fr` | 22 | string |
| `.ps` | 22 | string |
| `.ru` | 22 | string |
| `.zh` | 22 | string |

### mx_projects.admins (jsonb)

| path | rows | types |
|---|---:|---|
| `[]` | 23 | number |

### mx_projects.members (jsonb)

| path | rows | types |
|---|---:|---|
| `[]` | 21 | number |

### mx_projects.publishers (jsonb)

| path | rows | types |
|---|---:|---|
| `[]` | 22 | number |

### mx_projects.map_position (jsonb)

| path | rows | types |
|---|---:|---|
| `.*` | 1 | number |
| `.bearing` | 22 | number |
| `.e` | 22 | number |
| `.fitToBounds` | 22 | boolean |
| `.lat` | 23 | number |
| `.lng` | 23 | number |
| `.n` | 22 | number |
| `.pitch` | 22 | number |
| `.s` | 22 | number |
| `.useMaxBounds` | 5 | boolean |
| `.w` | 22 | number |
| `.z` | 22 | number |

### mx_projects.countries (jsonb)

| path | rows | types |
|---|---:|---|
| `[]` | 9 | string |

### mx_projects.views_external (jsonb)

| path | rows | types |
|---|---:|---|
| `[]` | 20 | string |

### mx_projects.contacts (jsonb)

| path | rows | types |
|---|---:|---|
| `[]` | 23 | number |

### mx_projects.states_views (jsonb)

| path | rows | types |
|---|---:|---|
| `[]` | 12 | object |
| `[].id` | 12 | string |
| `[].label` | 12 | object |
| `[].label.en` | 12 | string |
| `[].label.fr` | 12 | string |
| `[].state` | 12 | array |
| `[].state[]` | 12 | object |
| `[].state[].collapsed` | 7 | boolean |
| `[].state[].color` | 7 | string |
| `[].state[].date` | 7 | string |
| `[].state[].group` | 12 | string |
| `[].state[].id` | 12 | string |
| `[].state[].invisible` | 7 | boolean |
| `[].state[].title` | 7 | object |
| `[].state[].title.en` | 7 | string |
| `[].state[].type` | 12 | string |

### mx_projects.map_projection (jsonb)

| path | rows | types |
|---|---:|---|
| `.disableGlobe` | 5 | boolean |
| `.name` | 5 | string |

### mx_sources.target (jsonb)

| path | rows | types |
|---|---:|---|
| `[]` | 248 | string |

### mx_sources.data (jsonb)

| path | rows | types |
|---|---:|---|
| `.join` | 32 | object |
| `.join.*` | 2 | object |
| `.join.*.*` | 2 | string |
| `.join.base` | 32 | object |
| `.join.base.columns` | 32 | array |
| `.join.base.columns[]` | 1 | string |
| `.join.base.id_source` | 32 | string |
| `.join.base.prefix` | 31 | string |
| `.join.id_source` | 32 | string |
| `.join.joins` | 32 | array |
| `.join.joins[]` | 32 | object |
| `.join.joins[].*` | 1 | string |
| `.join.joins[].column_base` | 30 | string |
| `.join.joins[].column_join` | 30 | string |
| `.join.joins[].columns` | 30 | array |
| `.join.joins[].columns[]` | 1 | string |
| `.join.joins[].id_source` | 30 | string |
| `.join.joins[].prefix` | 31 | string |
| `.join.joins[].type` | 32 | string |
| `.join.version` | 32 | string |
| `.md5` | 232 | object,string |
| `.meta` | 898 | object |
| `.meta.access` | 186 | object |
| `.meta.access.rolesRead` | 186 | array |
| `.meta.access.rolesRead[]` | 186 | string |
| `.meta.annex` | 300 | object |
| `.meta.annex.references` | 300 | array |
| `.meta.annex.references[]` | 254 | object |
| `.meta.annex.references[].url` | 254 | string |
| `.meta.contact` | 300 | object |
| `.meta.contact.contacts` | 300 | array |
| `.meta.contact.contacts[]` | 121 | object |
| `.meta.contact.contacts[].address` | 121 | string |
| `.meta.contact.contacts[].email` | 121 | string |
| `.meta.contact.contacts[].function` | 121 | string |
| `.meta.contact.contacts[].name` | 121 | string |
| `.meta.integrity` | 252 | object |
| `.meta.integrity.di_1_1` | 252 | string |
| `.meta.integrity.di_1_2` | 252 | string |
| `.meta.integrity.di_1_3` | 252 | string |
| `.meta.integrity.di_1_4` | 252 | string |
| `.meta.integrity.di_2_1` | 252 | string |
| `.meta.integrity.di_2_2` | 252 | string |
| `.meta.integrity.di_2_3` | 252 | string |
| `.meta.integrity.di_2_4` | 252 | string |
| `.meta.integrity.di_3_1` | 252 | string |
| `.meta.integrity.di_3_2` | 252 | string |
| `.meta.integrity.di_3_3` | 252 | string |
| `.meta.integrity.di_3_4` | 252 | string |
| `.meta.integrity.di_4_1` | 252 | string |
| `.meta.integrity.di_4_2` | 252 | string |
| `.meta.integrity.di_4_3` | 252 | string |
| `.meta.integrity.di_4_4` | 252 | string |
| `.meta.license` | 300 | object |
| `.meta.license.licenses` | 300 | array |
| `.meta.license.licenses[]` | 79 | object |
| `.meta.license.licenses[].name` | 79 | string |
| `.meta.license.licenses[].text` | 79 | string |
| `.meta.origin` | 300 | object |
| `.meta.origin.homepage` | 300 | object |
| `.meta.origin.homepage.url` | 300 | string |
| `.meta.origin.source` | 300 | object |
| `.meta.origin.source.urls` | 300 | array |
| `.meta.origin.source.urls[]` | 266 | object |
| `.meta.origin.source.urls[].is_download_link` | 266 | boolean |
| `.meta.origin.source.urls[].label` | 12 | string |
| `.meta.origin.source.urls[].url` | 266 | string |
| `.meta.spatial` | 325 | object |
| `.meta.spatial.bbox` | 323 | object |
| `.meta.spatial.bbox.lat_max` | 323 | number |
| `.meta.spatial.bbox.lat_min` | 323 | number |
| `.meta.spatial.bbox.lng_max` | 323 | number |
| `.meta.spatial.bbox.lng_min` | 323 | number |
| `.meta.spatial.crs` | 300 | object |
| `.meta.spatial.crs.code` | 300 | string |
| `.meta.spatial.crs.url` | 300 | string |
| `.meta.temporal` | 300 | object |
| `.meta.temporal.issuance` | 300 | object |
| `.meta.temporal.issuance.modified_at` | 300 | string |
| `.meta.temporal.issuance.periodicity` | 300 | string |
| `.meta.temporal.issuance.released_at` | 300 | string |
| `.meta.temporal.range` | 300 | object |
| `.meta.temporal.range.end_at` | 300 | string |
| `.meta.temporal.range.is_timeless` | 300 | boolean |
| `.meta.temporal.range.start_at` | 300 | string |
| `.meta.text` | 898 | object |
| `.meta.text.abstract` | 302 | object |
| `.meta.text.abstract.ar` | 47 | string |
| `.meta.text.abstract.bn` | 300 | string |
| `.meta.text.abstract.de` | 300 | string |
| `.meta.text.abstract.en` | 300 | string |
| `.meta.text.abstract.es` | 300 | string |
| `.meta.text.abstract.fa` | 300 | string |
| `.meta.text.abstract.fr` | 300 | string |
| `.meta.text.abstract.ps` | 300 | string |
| `.meta.text.abstract.ru` | 300 | string |
| `.meta.text.abstract.zh` | 300 | string |
| `.meta.text.attributes` | 278 | object |
| `.meta.text.attributes.*` | 177 | object |
| `.meta.text.attributes_alias` | 55 | object |
| `.meta.text.attributes_alias.*` | 55 | object |
| `.meta.text.attributes_alias.*.ar` | 25 | string |
| `.meta.text.attributes_alias.*.bn` | 55 | string |
| `.meta.text.attributes_alias.*.de` | 55 | string |
| `.meta.text.attributes_alias.*.en` | 55 | string |
| `.meta.text.attributes_alias.*.es` | 55 | string |
| `.meta.text.attributes_alias.*.fa` | 55 | string |
| `.meta.text.attributes_alias.*.fr` | 55 | string |
| `.meta.text.attributes_alias.*.ps` | 55 | string |
| `.meta.text.attributes_alias.*.ru` | 55 | string |
| `.meta.text.attributes_alias.*.zh` | 55 | string |
| `.meta.text.attributes.*.ar` | 25 | string |
| `.meta.text.attributes.*.bn` | 177 | string |
| `.meta.text.attributes.*.de` | 177 | string |
| `.meta.text.attributes.*.en` | 177 | string |
| `.meta.text.attributes.*.es` | 177 | string |
| `.meta.text.attributes.*.fa` | 177 | string |
| `.meta.text.attributes.*.fr` | 177 | string |
| `.meta.text.attributes.*.ps` | 177 | string |
| `.meta.text.attributes.*.ru` | 177 | string |
| `.meta.text.attributes.*.zh` | 177 | string |
| `.meta.text.citation` | 9 | string |
| `.meta.text.data_attribution` | 9 | string |
| `.meta.text.keywords` | 300 | object |
| `.meta.text.keywords.keys` | 300 | array,string |
| `.meta.text.keywords.keys[]` | 281 | string |
| `.meta.text.keywords.keys_gemet` | 45 | array,string |
| `.meta.text.keywords.keys_gemet[]` | 10 | string |
| `.meta.text.keywords.keys_m49` | 47 | array,string |
| `.meta.text.keywords.keys_m49[]` | 44 | string |
| `.meta.text.keywords.keys_topic` | 9 | array |
| `.meta.text.keywords.keys_topic[]` | 2 | string |
| `.meta.text.language` | 300 | object |
| `.meta.text.language.codes` | 300 | array |
| `.meta.text.language.codes[]` | 71 | object |
| `.meta.text.language.codes[].code` | 71 | string |
| `.meta.text.notes` | 300 | object |
| `.meta.text.notes.ar` | 47 | string |
| `.meta.text.notes.bn` | 300 | string |
| `.meta.text.notes.de` | 300 | string |
| `.meta.text.notes.en` | 300 | string |
| `.meta.text.notes.es` | 300 | string |
| `.meta.text.notes.fa` | 300 | string |
| `.meta.text.notes.fr` | 300 | string |
| `.meta.text.notes.ps` | 300 | string |
| `.meta.text.notes.ru` | 300 | string |
| `.meta.text.notes.zh` | 300 | string |
| `.meta.text.title` | 898 | object |
| `.meta.text.title.ar` | 47 | string |
| `.meta.text.title.bn` | 431 | string |
| `.meta.text.title.de` | 431 | string |
| `.meta.text.title.en` | 894 | string |
| `.meta.text.title.es` | 431 | string |
| `.meta.text.title.fa` | 431 | string |
| `.meta.text.title.fr` | 435 | string |
| `.meta.text.title.ps` | 429 | string |
| `.meta.text.title.ru` | 431 | string |
| `.meta.text.title.zh` | 431 | string |
| `.settings` | 5 | object |
| `.settings.editor` | 5 | object |
| `.settings.editor.columns_order` | 5 | array |
| `.settings.editor.columns_order[]` | 5 | string |

### mx_sources.readers (jsonb)

| path | rows | types |
|---|---:|---|
| `[]` | 817 | string |

### mx_sources.editors (jsonb)

| path | rows | types |
|---|---:|---|
| `[]` | 819 | string |

### mx_sources.services (jsonb)

| path | rows | types |
|---|---:|---|
| `[]` | 128 | string |

### mx_themes.colors (jsonb)

| path | rows | types |
|---|---:|---|
| `.*` | 20 | object |
| `.*.color` | 20 | string |
| `.*.font` | 20 | string |
| `.*.visibility` | 20 | string |

### mx_themes.description (jsonb)

| path | rows | types |
|---|---:|---|
| `.en` | 20 | string |

### mx_themes.label (jsonb)

| path | rows | types |
|---|---:|---|
| `.en` | 20 | string |

### mx_users.data (jsonb)

| path | rows | types |
|---|---:|---|
| `.admin` | 52 | object |
| `.admin.roles` | 52 | array |
| `.admin.roles[]` | 52 | object |
| `.admin.roles[].project` | 52 | string |
| `.admin.roles[].role` | 52 | string |
| `.user` | 91 | object |
| `.user.cache` | 91 | object |
| `.user.cache.last_language` | 86 | string |
| `.user.cache.last_project` | 86 | string |
| `.user.cache.last_story` | 7 | string |
| `.user.cache.last_story_map` | 25 | object |
| `.user.preferences` | 16 | object |
| `.user.preferences.*` | 2 | array |
| `.user.preferences.*[]` | 2 | string |
| `.user.preferences.about` | 7 | string |
| `.user.preferences.language` | 15 | string |
| `.user.preferences.last_project` | 3 | string |

### mx_views.target (jsonb)

| path | rows | types |
|---|---:|---|
| `[]` | 193 | string |

### mx_views.data (jsonb)

| path | rows | types |
|---|---:|---|
| `.abstract` | 832 | array,object |
| `.abstract.ar` | 90 | string |
| `.abstract.bn` | 714 | string |
| `.abstract.de` | 714 | string |
| `.abstract.en` | 725 | string |
| `.abstract.es` | 714 | string |
| `.abstract.fa` | 713 | string |
| `.abstract.fr` | 716 | string |
| `.abstract.ps` | 697 | string |
| `.abstract.ru` | 714 | string |
| `.abstract.zh` | 714 | string |
| `.attribute` | 509 | object |
| `.attribute.distincts` | 424 | number |
| `.attribute.max` | 424 | null,number,string |
| `.attribute.min` | 424 | null,number,string |
| `.attribute.name` | 509 | string |
| `.attribute.names` | 500 | array,string |
| `.attribute.names[]` | 323 | string |
| `.attribute.nulls` | 424 | number |
| `.attribute.rows` | 424 | number |
| `.attribute.sample` | 424 | array,null,number,string |
| `.attribute.sample[]` | 366 | null,number,string |
| `.attribute.table` | 398 | array |
| `.attribute.table[]` | 398 | object |
| `.attribute.table[].count` | 398 | number |
| `.attribute.table[].value` | 389 | number,string |
| `.attribute.table[].values` | 8 | number,string |
| `.attribute.type` | 509 | object,string |
| `.classes` | 522 | array,string |
| `.classes[]` | 298 | string |
| `.collections` | 718 | array,string |
| `.collections[]` | 224 | string |
| `.dashboard` | 54 | object |
| `.dashboard.disabled` | 27 | boolean |
| `.dashboard.layout` | 28 | string |
| `.dashboard.modules` | 43 | array,string |
| `.dashboard.modules[]` | 6 | string |
| `.dashboard.panel_init_close` | 27 | boolean |
| `.dashboard.title` | 27 | object |
| `.dashboard.title.bn` | 27 | string |
| `.dashboard.title.de` | 27 | string |
| `.dashboard.title.en` | 27 | string |
| `.dashboard.title.es` | 27 | string |
| `.dashboard.title.fa` | 27 | string |
| `.dashboard.title.fr` | 27 | string |
| `.dashboard.title.ps` | 27 | string |
| `.dashboard.title.ru` | 27 | string |
| `.dashboard.title.zh` | 27 | string |
| `.dashboard.widgets` | 54 | array |
| `.dashboard.widgets[]` | 51 | object |
| `.dashboard.widgets[].addColorBackground` | 26 | boolean |
| `.dashboard.widgets[].attribution` | 17 | string |
| `.dashboard.widgets[].colorBackground` | 26 | string |
| `.dashboard.widgets[].disabled` | 24 | boolean |
| `.dashboard.widgets[].height` | 51 | string |
| `.dashboard.widgets[].name` | 11 | string |
| `.dashboard.widgets[].script` | 51 | string |
| `.dashboard.widgets[].source` | 51 | string |
| `.dashboard.widgets[].sourceIgnoreEmpty` | 34 | boolean |
| `.dashboard.widgets[].width` | 51 | string |
| `.geometry` | 509 | object |
| `.geometry.centroid` | 424 | object |
| `.geometry.centroid.lat` | 424 | number |
| `.geometry.centroid.lng` | 424 | number |
| `.geometry.count` | 8 | number |
| `.geometry.extent` | 424 | object |
| `.geometry.extent.lat1` | 424 | number |
| `.geometry.extent.lat2` | 424 | number |
| `.geometry.extent.lng1` | 424 | number |
| `.geometry.extent.lng2` | 424 | number |
| `.geometry.type` | 509 | string |
| `.methods` | 17 | string |
| `.names` | 3 | array |
| `.names[]` | 3 | string |
| `.period` | 446 | object |
| `.period.density` | 446 | array,object |
| `.period.density.n` | 31 | array,number |
| `.period.density.n[]` | 30 | number |
| `.period.density.year` | 31 | array,number |
| `.period.density.year[]` | 30 | number |
| `.period.extent` | 446 | array,object |
| `.period.extent.max` | 31 | number |
| `.period.extent.min` | 31 | number |
| `.projects` | 705 | array,string |
| `.projects[]` | 116 | string |
| `.source` | 682 | object |
| `.source.allowDownload` | 67 | boolean,object |
| `.source.attribution` | 501 | string |
| `.source.layerInfo` | 509 | object |
| `.source.layerInfo.maskName` | 500 | null,object,string |
| `.source.layerInfo.meta` | 8 | object |
| `.source.layerInfo.meta.access` | 8 | object |
| `.source.layerInfo.meta.access.roles` | 8 | object |
| `.source.layerInfo.meta.access.roles.names` | 8 | array |
| `.source.layerInfo.meta.access.roles.names[]` | 8 | object |
| `.source.layerInfo.meta.access.roles.names[].role` | 8 | string |
| `.source.layerInfo.meta.annex` | 8 | object |
| `.source.layerInfo.meta.annex.references` | 8 | array |
| `.source.layerInfo.meta.annex.references[]` | 8 | object |
| `.source.layerInfo.meta.annex.references[].url` | 8 | string |
| `.source.layerInfo.meta.contact` | 8 | object |
| `.source.layerInfo.meta.contact.contacts` | 8 | array |
| `.source.layerInfo.meta.contact.contacts[]` | 4 | object |
| `.source.layerInfo.meta.contact.contacts[].address` | 4 | string |
| `.source.layerInfo.meta.contact.contacts[].email` | 4 | string |
| `.source.layerInfo.meta.contact.contacts[].function` | 4 | string |
| `.source.layerInfo.meta.contact.contacts[].name` | 4 | string |
| `.source.layerInfo.meta.integrity` | 8 | object |
| `.source.layerInfo.meta.integrity.di_1_1` | 8 | string |
| `.source.layerInfo.meta.integrity.di_1_2` | 8 | string |
| `.source.layerInfo.meta.integrity.di_1_3` | 8 | string |
| `.source.layerInfo.meta.integrity.di_1_4` | 8 | string |
| `.source.layerInfo.meta.integrity.di_2_1` | 8 | string |
| `.source.layerInfo.meta.integrity.di_2_2` | 8 | string |
| `.source.layerInfo.meta.integrity.di_2_3` | 8 | string |
| `.source.layerInfo.meta.integrity.di_2_4` | 8 | string |
| `.source.layerInfo.meta.integrity.di_3_1` | 8 | string |
| `.source.layerInfo.meta.integrity.di_3_2` | 8 | string |
| `.source.layerInfo.meta.integrity.di_3_3` | 8 | string |
| `.source.layerInfo.meta.integrity.di_3_4` | 8 | string |
| `.source.layerInfo.meta.integrity.di_4_1` | 8 | string |
| `.source.layerInfo.meta.integrity.di_4_2` | 8 | string |
| `.source.layerInfo.meta.integrity.di_4_3` | 8 | string |
| `.source.layerInfo.meta.integrity.di_4_4` | 8 | string |
| `.source.layerInfo.meta.license` | 8 | object |
| `.source.layerInfo.meta.license.licenses` | 8 | array |
| `.source.layerInfo.meta.license.licenses[]` | 4 | object |
| `.source.layerInfo.meta.license.licenses[].name` | 4 | string |
| `.source.layerInfo.meta.license.licenses[].text` | 4 | string |
| `.source.layerInfo.meta.origin` | 8 | object |
| `.source.layerInfo.meta.origin.homepage` | 8 | object |
| `.source.layerInfo.meta.origin.homepage.url` | 8 | string |
| `.source.layerInfo.meta.origin.source` | 8 | object |
| `.source.layerInfo.meta.origin.source.urls` | 8 | array |
| `.source.layerInfo.meta.origin.source.urls[]` | 8 | object |
| `.source.layerInfo.meta.origin.source.urls[].is_download_link` | 8 | boolean |
| `.source.layerInfo.meta.origin.source.urls[].url` | 8 | string |
| `.source.layerInfo.meta.spatial` | 8 | object |
| `.source.layerInfo.meta.spatial.bbox` | 8 | object |
| `.source.layerInfo.meta.spatial.bbox.lat_max` | 8 | number |
| `.source.layerInfo.meta.spatial.bbox.lat_min` | 8 | number |
| `.source.layerInfo.meta.spatial.bbox.lng_max` | 8 | number |
| `.source.layerInfo.meta.spatial.bbox.lng_min` | 8 | number |
| `.source.layerInfo.meta.spatial.crs` | 8 | object |
| `.source.layerInfo.meta.spatial.crs.code` | 8 | string |
| `.source.layerInfo.meta.spatial.crs.url` | 8 | string |
| `.source.layerInfo.meta.temporal` | 8 | object |
| `.source.layerInfo.meta.temporal.issuance` | 8 | object |
| `.source.layerInfo.meta.temporal.issuance.modified_at` | 8 | string |
| `.source.layerInfo.meta.temporal.issuance.periodicity` | 8 | string |
| `.source.layerInfo.meta.temporal.issuance.released_at` | 8 | string |
| `.source.layerInfo.meta.temporal.range` | 8 | object |
| `.source.layerInfo.meta.temporal.range.end_at` | 8 | string |
| `.source.layerInfo.meta.temporal.range.is_timeless` | 8 | boolean |
| `.source.layerInfo.meta.temporal.range.start_at` | 8 | string |
| `.source.layerInfo.meta.text` | 8 | object |
| `.source.layerInfo.meta.text.abstract` | 8 | object |
| `.source.layerInfo.meta.text.abstract.bn` | 8 | string |
| `.source.layerInfo.meta.text.abstract.de` | 8 | string |
| `.source.layerInfo.meta.text.abstract.en` | 8 | string |
| `.source.layerInfo.meta.text.abstract.es` | 8 | string |
| `.source.layerInfo.meta.text.abstract.fa` | 4 | string |
| `.source.layerInfo.meta.text.abstract.fr` | 8 | string |
| `.source.layerInfo.meta.text.abstract.ru` | 8 | string |
| `.source.layerInfo.meta.text.abstract.zh` | 8 | string |
| `.source.layerInfo.meta.text.attributes` | 8 | object |
| `.source.layerInfo.meta.text.attributes.*` | 6 | object |
| `.source.layerInfo.meta.text.attributes.*.*` | 2 | string |
| `.source.layerInfo.meta.text.attributes.*.bn` | 6 | string |
| `.source.layerInfo.meta.text.attributes.*.de` | 6 | string |
| `.source.layerInfo.meta.text.attributes.*.en` | 6 | string |
| `.source.layerInfo.meta.text.attributes.*.es` | 6 | string |
| `.source.layerInfo.meta.text.attributes.*.fr` | 6 | string |
| `.source.layerInfo.meta.text.attributes.*.ru` | 6 | string |
| `.source.layerInfo.meta.text.attributes.*.zh` | 6 | string |
| `.source.layerInfo.meta.text.keywords` | 8 | object |
| `.source.layerInfo.meta.text.keywords.keys` | 8 | array,string |
| `.source.layerInfo.meta.text.keywords.keys[]` | 3 | string |
| `.source.layerInfo.meta.text.language` | 8 | object |
| `.source.layerInfo.meta.text.language.codes` | 8 | array |
| `.source.layerInfo.meta.text.language.codes[]` | 3 | object |
| `.source.layerInfo.meta.text.language.codes[].code` | 3 | string |
| `.source.layerInfo.meta.text.title` | 8 | object |
| `.source.layerInfo.meta.text.title.bn` | 8 | string |
| `.source.layerInfo.meta.text.title.de` | 8 | string |
| `.source.layerInfo.meta.text.title.en` | 8 | string |
| `.source.layerInfo.meta.text.title.es` | 8 | string |
| `.source.layerInfo.meta.text.title.fa` | 4 | string |
| `.source.layerInfo.meta.text.title.fr` | 8 | string |
| `.source.layerInfo.meta.text.title.ru` | 8 | string |
| `.source.layerInfo.meta.text.title.zh` | 8 | string |
| `.source.layerInfo.name` | 509 | string |
| `.source.legend` | 142 | string |
| `.source.legendTitles` | 21 | object |
| `.source.legendTitles.ar` | 13 | string |
| `.source.legendTitles.bn` | 21 | string |
| `.source.legendTitles.de` | 21 | string |
| `.source.legendTitles.en` | 21 | string |
| `.source.legendTitles.es` | 21 | string |
| `.source.legendTitles.fa` | 21 | string |
| `.source.legendTitles.fr` | 21 | string |
| `.source.legendTitles.ps` | 21 | string |
| `.source.legendTitles.ru` | 21 | string |
| `.source.legendTitles.zh` | 21 | string |
| `.source.metadataId` | 173 | string |
| `.source.tiles` | 144 | array |
| `.source.tiles[]` | 144 | string |
| `.source.tileSize` | 144 | number |
| `.source.type` | 653 | string |
| `.source.urlDownload` | 34 | string |
| `.source.urlMetadata` | 127 | string |
| `.source.useMirror` | 14 | boolean |
| `.story` | 86 | object |
| `.story.settings` | 76 | object |
| `.story.settings.*` | 2 | string |
| `.story.settings.class_wrapper` | 76 | string |
| `.story.settings.dashboards_panel_behaviour` | 12 | string |
| `.story.settings.legends_panel_behaviour` | 12 | string |
| `.story.settings.opacity_auto_timeout` | 12 | number |
| `.story.settings.projection_name` | 10 | string |
| `.story.settings.theme` | 10 | string |
| `.story.steps` | 86 | array |
| `.story.steps[]` | 84 | object |
| `.story.steps[].*` | 2 | string |
| `.story.steps[].animation` | 74 | object |
| `.story.steps[].animation.duration` | 74 | number |
| `.story.steps[].animation.easing` | 74 | string |
| `.story.steps[].animation.easing_power` | 74 | number |
| `.story.steps[].animation.method` | 74 | string |
| `.story.steps[].autoplay` | 74 | object |
| `.story.steps[].autoplay.duration` | 74 | number |
| `.story.steps[].autoplay.easing` | 74 | string |
| `.story.steps[].autoplay.easing_power` | 74 | number |
| `.story.steps[].autoplay.timeout` | 74 | number |
| `.story.steps[].base_layer` | 13 | object |
| `.story.steps[].base_layer.add_3d_terrain` | 13 | boolean |
| `.story.steps[].base_layer.add_aerial` | 13 | boolean |
| `.story.steps[].dashboards_panel_behaviour` | 12 | string |
| `.story.steps[].legends_panel_behaviour` | 12 | string |
| `.story.steps[].name` | 74 | string |
| `.story.steps[].position` | 84 | object |
| `.story.steps[].position.bearing` | 84 | number |
| `.story.steps[].position.e` | 74 | number |
| `.story.steps[].position.lat` | 84 | number |
| `.story.steps[].position.lng` | 84 | number |
| `.story.steps[].position.n` | 74 | number |
| `.story.steps[].position.pitch` | 84 | number |
| `.story.steps[].position.s` | 74 | number |
| `.story.steps[].position.w` | 74 | number |
| `.story.steps[].position.z` | 84 | number |
| `.story.steps[].slides` | 84 | array |
| `.story.steps[].slides[]` | 77 | object |
| `.story.steps[].slides[].classes` | 77 | array |
| `.story.steps[].slides[].classes[]` | 56 | object |
| `.story.steps[].slides[].classes[].name` | 56 | string |
| `.story.steps[].slides[].color_bg` | 77 | string |
| `.story.steps[].slides[].color_fg` | 77 | string |
| `.story.steps[].slides[].effects` | 77 | array |
| `.story.steps[].slides[].effects[]` | 20 | object |
| `.story.steps[].slides[].effects[].e` | 20 | number |
| `.story.steps[].slides[].effects[].f` | 20 | number |
| `.story.steps[].slides[].effects[].o` | 20 | number |
| `.story.steps[].slides[].effects[].s` | 20 | number |
| `.story.steps[].slides[].effects[].t` | 20 | number |
| `.story.steps[].slides[].html` | 77 | object |
| `.story.steps[].slides[].html.ar` | 11 | string |
| `.story.steps[].slides[].html.bn` | 77 | string |
| `.story.steps[].slides[].html.de` | 77 | string |
| `.story.steps[].slides[].html.en` | 77 | string |
| `.story.steps[].slides[].html.es` | 77 | string |
| `.story.steps[].slides[].html.fa` | 77 | string |
| `.story.steps[].slides[].html.fr` | 77 | string |
| `.story.steps[].slides[].html.ps` | 73 | string |
| `.story.steps[].slides[].html.ru` | 77 | string |
| `.story.steps[].slides[].html.zh` | 77 | string |
| `.story.steps[].slides[].name` | 67 | string |
| `.story.steps[].slides[].opacity_bg` | 77 | number |
| `.story.steps[].slides[].scroll_enable` | 77 | boolean |
| `.story.steps[].slides[].size_text` | 77 | number |
| `.story.steps[].views` | 84 | array |
| `.story.steps[].views[]` | 69 | object,string |
| `.story.steps[].views[].view` | 64 | string |
| `.style` | 502 | array,object |
| `.style.*` | 1 | string |
| `.style.custom` | 421 | object |
| `.style.custom.json` | 421 | string |
| `.style.dataDrivenChoice` | 22 | array,string |
| `.style.dataDrivenChoice[]` | 7 | string |
| `.style.dataDrivenEnable` | 22 | boolean |
| `.style.dataDrivenMethod` | 16 | object,string |
| `.style.hideNulls` | 397 | boolean |
| `.style.includeUpperBoundInInterval` | 31 | boolean |
| `.style._mapbox` | 80 | object,string |
| `.style._mapbox.*` | 1 | object |
| `.style._mapbox.*.*` | 1 | number,string |
| `.style._mapbox.fog` | 20 | object |
| `.style._mapbox.fog.color` | 20 | array |
| `.style._mapbox.fog.color[]` | 20 | array,number,string |
| `.style._mapbox.fog.color[][]` | 13 | string |
| `.style._mapbox.fog.high-color` | 20 | string |
| `.style._mapbox.fog.horizon-blend` | 20 | array |
| `.style._mapbox.fog.horizon-blend[]` | 20 | array,number,string |
| `.style._mapbox.fog.horizon-blend[][]` | 13 | string |
| `.style._mapbox.fog.range` | 20 | array |
| `.style._mapbox.fog.range[]` | 20 | number |
| `.style._mapbox.fog.space-color` | 20 | array,string |
| `.style._mapbox.fog.space-color[]` | 5 | array,number,string |
| `.style._mapbox.fog.space-color[][]` | 4 | string |
| `.style._mapbox.fog.star-intensity` | 20 | array,number |
| `.style._mapbox.fog.star-intensity[]` | 5 | array,number,string |
| `.style._mapbox.fog.star-intensity[][]` | 4 | string |
| `.style._mapbox.glyphs` | 38 | string |
| `.style._mapbox.layers` | 38 | array |
| `.style._mapbox.layers[]` | 38 | object |
| `.style._mapbox.layers[].*` | 1 | number |
| `.style._mapbox.layers[].filter` | 38 | array |
| `.style._mapbox.layers[].filter[]` | 38 | array,number,string |
| `.style._mapbox.layers[].filter[][]` | 38 | array,number,string |
| `.style._mapbox.layers[].filter[][][]` | 37 | array,number,object,string |
| `.style._mapbox.layers[].id` | 38 | string |
| `.style._mapbox.layers[].layout` | 6 | object |
| `.style._mapbox.layers[].layout.*` | 2 | string |
| `.style._mapbox.layers[].layout.icon-allow-overlap` | 3 | boolean |
| `.style._mapbox.layers[].layout.icon-anchor` | 3 | string |
| `.style._mapbox.layers[].layout.icon-ignore-placement` | 3 | boolean |
| `.style._mapbox.layers[].layout.icon-image` | 3 | string |
| `.style._mapbox.layers[].layout.icon-optional` | 3 | boolean |
| `.style._mapbox.layers[].layout.icon-size` | 3 | array,number |
| `.style._mapbox.layers[].layout.icon-size[]` | 2 | number,string |
| `.style._mapbox.layers[].layout.text-field` | 3 | string |
| `.style._mapbox.layers[].layout.text-font` | 3 | array,string |
| `.style._mapbox.layers[].layout.text-font[]` | 2 | string |
| `.style._mapbox.layers[].layout.text-justify` | 3 | string |
| `.style._mapbox.layers[].layout.text-radial-offset` | 3 | number |
| `.style._mapbox.layers[].layout.text-size` | 3 | array |
| `.style._mapbox.layers[].layout.text-size[]` | 3 | array,number,string |
| `.style._mapbox.layers[].layout.text-size[][]` | 2 | number,string |
| `.style._mapbox.layers[].layout.text-variable-anchor` | 3 | array |
| `.style._mapbox.layers[].layout.text-variable-anchor[]` | 2 | string |
| `.style._mapbox.layers[].metadata` | 38 | object |
| `.style._mapbox.layers[].metadata.position` | 38 | number |
| `.style._mapbox.layers[].metadata.priority` | 38 | number |
| `.style._mapbox.layers[].metadata.type` | 37 | string |
| `.style._mapbox.layers[].paint` | 38 | object |
| `.style._mapbox.layers[].paint.*` | 2 | number,string |
| `.style._mapbox.layers[].paint.circle-color` | 6 | string |
| `.style._mapbox.layers[].paint.circle-radius` | 6 | number |
| `.style._mapbox.layers[].paint.fill-antialias` | 3 | boolean |
| `.style._mapbox.layers[].paint.fill-color` | 26 | string |
| `.style._mapbox.layers[].paint.fill-pattern` | 3 | string |
| `.style._mapbox.layers[].paint.icon-color` | 3 | string |
| `.style._mapbox.layers[].paint.icon-halo-color` | 3 | string |
| `.style._mapbox.layers[].paint.icon-halo-width` | 3 | number |
| `.style._mapbox.layers[].paint.icon-opacity` | 3 | number |
| `.style._mapbox.layers[].paint.text-color` | 3 | string |
| `.style._mapbox.layers[].paint.text-halo-blur` | 3 | number |
| `.style._mapbox.layers[].paint.text-halo-color` | 3 | string |
| `.style._mapbox.layers[].paint.text-halo-width` | 3 | number |
| `.style._mapbox.layers[].paint.text-translate` | 3 | array |
| `.style._mapbox.layers[].paint.text-translate[]` | 3 | number |
| `.style._mapbox.layers[].source` | 38 | string |
| `.style._mapbox.layers[].source-layer` | 38 | string |
| `.style._mapbox.layers[].type` | 38 | string |
| `.style._mapbox.name` | 38 | string |
| `.style._mapbox.projection` | 7 | object |
| `.style._mapbox.projection.type` | 7 | string |
| `.style._mapbox.sources` | 38 | object |
| `.style._mapbox.sources.<mx-id>` | 38 | object |
| `.style._mapbox.sources.<mx-id>.allowDownload` | 3 | boolean |
| `.style._mapbox.sources.<mx-id>.attribution` | 36 | string |
| `.style._mapbox.sources.<mx-id>.layerInfo` | 38 | object |
| `.style._mapbox.sources.<mx-id>.layerInfo.maskName` | 38 | object,string |
| `.style._mapbox.sources.<mx-id>.layerInfo.name` | 38 | string |
| `.style._mapbox.sources.<mx-id>.promoteId` | 38 | string |
| `.style._mapbox.sources.<mx-id>.tiles` | 38 | array |
| `.style._mapbox.sources.<mx-id>.tiles[]` | 38 | string |
| `.style._mapbox.sources.<mx-id>.type` | 38 | string |
| `.style._mapbox.sprite` | 38 | array,string |
| `.style._mapbox.sprite[]` | 7 | object |
| `.style._mapbox.sprite[].id` | 7 | string |
| `.style._mapbox.sprite[].url` | 7 | string |
| `.style._mapbox.version` | 38 | number |
| `.style.nulls` | 400 | array |
| `.style.nulls[]` | 400 | object |
| `.style.nulls[].color` | 400 | string |
| `.style.nulls[].label_ar` | 70 | string |
| `.style.nulls[].label_bn` | 400 | string |
| `.style.nulls[].label_de` | 400 | string |
| `.style.nulls[].label_en` | 400 | string |
| `.style.nulls[].label_es` | 400 | string |
| `.style.nulls[].label_fa` | 400 | string |
| `.style.nulls[].label_fr` | 400 | string |
| `.style.nulls[].label_ps` | 400 | string |
| `.style.nulls[].label_ru` | 400 | string |
| `.style.nulls[].label_zh` | 400 | string |
| `.style.nulls[].opacity` | 400 | number |
| `.style.nulls[].size` | 400 | number |
| `.style.nulls[].sprite` | 400 | string |
| `.style.nulls[].value` | 400 | string |
| `.style.polygonBorderConfig` | 36 | object |
| `.style.polygonBorderConfig.color` | 36 | string |
| `.style.polygonBorderConfig.enable` | 36 | boolean |
| `.style.polygonBorderConfig.enableAutoColor` | 36 | boolean |
| `.style.polygonBorderConfig.opacity` | 36 | number |
| `.style.reverseLayer` | 404 | boolean |
| `.style.rules` | 465 | array,object |
| `.style.rules[]` | 461 | object |
| `.style.rules[].color` | 461 | string |
| `.style.rules[].label_ar` | 69 | string |
| `.style.rules[].label_bn` | 461 | string |
| `.style.rules[].label_de` | 461 | string |
| `.style.rules[].label_en` | 461 | string |
| `.style.rules[].label_es` | 461 | string |
| `.style.rules[].label_fa` | 440 | string |
| `.style.rules[].label_fr` | 461 | string |
| `.style.rules[].label_ps` | 428 | string |
| `.style.rules[].label_ru` | 461 | string |
| `.style.rules[].label_zh` | 461 | string |
| `.style.rules[].opacity` | 461 | number |
| `.style.rules[].size` | 461 | number |
| `.style.rules[].sprite` | 461 | string |
| `.style.rules[].value` | 461 | number,string |
| `.style.rules[].value_to` | 28 | number,object |
| `.style.showSymbolLabel` | 25 | boolean |
| `.style._sld` | 79 | string |
| `.style.spriteEnable` | 170 | boolean |
| `.style.titleLegend` | 416 | object |
| `.style.titleLegend.ar` | 70 | string |
| `.style.titleLegend.bn` | 416 | string |
| `.style.titleLegend.de` | 416 | string |
| `.style.titleLegend.en` | 416 | string |
| `.style.titleLegend.es` | 416 | string |
| `.style.titleLegend.fa` | 416 | string |
| `.style.titleLegend.fr` | 416 | string |
| `.style.titleLegend.ps` | 416 | string |
| `.style.titleLegend.ru` | 416 | string |
| `.style.titleLegend.zh` | 416 | string |
| `.style.zoomConfig` | 183 | object |
| `.style.zoomConfig.sizeFactorZoomExponent` | 183 | number |
| `.style.zoomConfig.sizeFactorZoomMax` | 183 | number |
| `.style.zoomConfig.sizeFactorZoomMin` | 183 | number |
| `.style.zoomConfig.zoomMax` | 183 | number |
| `.style.zoomConfig.zoomMin` | 183 | number |
| `.tiles` | 7 | object |
| `.tiles.usePostgis` | 7 | boolean |
| `.title` | 831 | object |
| `.title.ar` | 90 | string |
| `.title.bn` | 713 | string |
| `.title.de` | 713 | string |
| `.title.en` | 827 | string |
| `.title.es` | 713 | string |
| `.title.fa` | 712 | string |
| `.title.fr` | 718 | string |
| `.title.ps` | 697 | string |
| `.title.ru` | 713 | string |
| `.title.zh` | 713 | string |
| `.views` | 84 | array,string |
| `.views[]` | 65 | object,string |
| `.views[].*` | 2 | array,boolean,number,object,string |
| `.views[].*.*` | 1 | array,object,string |
| `.views[].*.*.*` | 1 | array,boolean,number,object,string |
| `.views[].*.*.*.*` | 1 | number,object,string |
| `.views[].*.*.*.*.*` | 1 | object |
| `.views[].*.*.*.*.*.*` | 1 | array,object,string |
| `.views[].*.*.*[]` | 1 | object,string |
| `.views[].*.*.*[].*` | 1 | number,string |
| `.views[].*[]` | 1 | string |
| `.views[].country` | 18 | string |
| `.views[].id` | 19 | string |
| `.views[].pid` | 18 | number |
| `.views[].target` | 18 | array,string |
| `.views[].target[]` | 18 | string |
| `.views[]._title` | 18 | object,string |
| `.views[].type` | 19 | string |

### mx_views.readers (jsonb)

| path | rows | types |
|---|---:|---|
| `[]` | 616 | string |

### mx_views.editors (jsonb)

| path | rows | types |
|---|---:|---|
| `[]` | 664 | number,string |
