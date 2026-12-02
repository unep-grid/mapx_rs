# Uploads

One server path for every way a file comes in: the upload manager, files
dropped on the map (a local view sent with its "Upload" tool) and scripted
batch imports. Legacy (`_mapx/api/modules/upload`) is the reference for the
behaviour: a vector file becomes a source of the project and a view of it,
shown at once in the views list.

## API

All routes need the publisher role in the project (admins and root too) and
only ever show the caller's own uploads (another user's id answers 404). The
answers are personal (`Cache-Control: no-store`). A signed-in
session is the credential today; API tokens for external apps come later and
fit the same routes.

| Route | Does |
|---|---|
| `POST /projects/{p}/uploads` | starts an upload: `{ filename, size, title?, language?, sourceSrs?, enableDownload?, enableWms?, createView?, attribute? }` → 201 and the upload |
| `PATCH /projects/{p}/uploads/{u}` | appends bytes at `Upload-Offset` (header) → the upload; the last byte starts the import |
| `GET /projects/{p}/uploads/{u}` | the upload: state, progress, messages, ids of what it made |
| `GET /projects/{p}/uploads` | `{ uploads, userId }`: the caller's last 100 uploads of the last 24 hours, newest first, and whose they are |
| `GET /epsg?q=` | EPSG coordinate systems of PostGIS by code or name, 20 at most (public, cached a day) |
| `DELETE /projects/{p}/uploads/{u}` | cancels it and removes its file (409 `busy` while importing or while a chunk is written) |

An upload as answered:

```json
{ "id": "…32 hex…", "filename": "rivers.gpkg", "size": 1048576, "offset": 1048576,
  "state": "done", "progress": 100,
  "messages": [{ "level": "warning", "code": "invalid_geometries", "count": 3 }],
  "sourceId": "mx_…", "viewId": "MX-…", "error": null,
  "createdAt": "…", "updatedAt": "…" }
```

- `state`: `receiving` → `queued` → `importing` → `done`, or `failed`,
  `canceled`. `progress` is 0–100 for the conversion.
- Resume: after a broken connection, `GET` gives `offset`; send the rest
  from there. A `PATCH` at another offset answers 409 with the current
  upload (its `offset`). One writer at a time: a `PATCH` holds the upload
  (a lease with a token in its row, ten minutes, across API instances) and
  another one answers 409 `busy`; a chunk must be written within its lease.
  Uploads left receiving for a day are canceled, never while a chunk is
  written.
- Limits: a chunk is at most 16 MiB; a file at most `MAPX_UPLOAD_MAX_BYTES`
  (200 MiB, as legacy; more than announced: 413) and
  `MAPX_UPLOAD_MAX_FEATURES` (5 000 000), and converted at most
  `MAPX_UPLOAD_MAX_TABLE_BYTES` (5 GiB in the database, indexes included:
  GDAL is stopped past it, `too_large`); a user has at most
  `MAPX_UPLOAD_ACTIVE_PER_USER` (10) uploads receiving or importing (429
  `too_many_uploads`), and all of them together at most
  `MAPX_UPLOAD_DISK_MAX_BYTES` (20 GiB: 507 `storage_full`).
- Refusals on `POST` (422, `fields`): `filename` (`unsupported_format`),
  `size` (`invalid`, or 413 `too_large`), `sourceSrs` (`invalid`), `title`,
  `language`.
- `error` (state `failed`) is a code with an optional `detail` (GDAL's own
  text): `no_layer` (nothing GDAL opens with the drivers of the extension),
  `no_crs` (give `sourceSrs`), `no_rows`, `too_many_features`, `too_large`,
  `no_attribute`, `no_geometry` (no point, line or polygon: geometry
  collections are not drawn), `conversion`, `timeout`, `interrupted` (the
  API stopped).
- `createView` (default true): a view with a vector source; false, the
  source alone. `attribute`: the view's attribute by its name in the file
  (GDAL lowercases names and turns other characters into `_`: both match);
  absent, or without values, the server picks one and warns
  `attribute_missing`.
- Warning codes: `attribute_missing` (`name`), `invalid_geometries` (`count`, kept, as legacy),
  `layers_ignored` (`names`: only the first layer with features is read).

A script with curl:

```sh
id=$(curl -s -b "$cookie" -H 'content-type: application/json' \
  -d '{"filename":"rivers.gpkg","size":'"$(stat -c%s rivers.gpkg)"'}' \
  "$api/projects/$p/uploads" | jq -r .id)
curl -s -b "$cookie" -X PATCH -H 'upload-offset: 0' \
  --data-binary @rivers.gpkg "$api/projects/$p/uploads/$id"   # ≤ 16 MiB; else in chunks
curl -s -b "$cookie" "$api/projects/$p/uploads/$id"           # until state is done or failed
```

## Formats

By file extension, as the legacy format list: GeoPackage (`.gpkg`),
GeoJSON (`.geojson`, `.json`), TopoJSON (`.topojson`), GML, GPX, KML,
SQLite (`.sqlite`, `.db`), DXF, CSV (a tabular source: no geometry, no
view), and a `.zip` holding any of them (a shapefile goes zipped: `.shp`
with its `.dbf`, `.shx`, `.prj`). A layer without geometry, zipped or not,
is a tabular source.

A PMTiles archive (`.pmtiles`) is a hosted file: kept as it is in the object
store, not converted, with its own size limit ([hosted.md](hosted.md)). A
GeoTIFF (`.tif`, `.tiff`) is converted to a COG and hosted the same way.


The input boundary (GDAL security guidance): GDAL opens a file with the
drivers of its extension only (`-if`), never one that reads other files or
the network on the file's behalf (VRT, LIBKML network links, WFS…), and
GML neither downloads schemas nor resolves links (`GML_DOWNLOAD_SCHEMA=NO`,
`GML_SKIP_RESOLVE_ELEMS=ALL`). The API
container should also have no route to internal services it does not use.

## Pipeline

1. The file is written under `MAPX_UPLOAD_DIR` (one file per upload).
2. `ogrinfo -json` lists the layers (answer bounded to 4 MiB); the first one
   with features is read.
3. `ogr2ogr` (spawned without a shell, the database password in the
   environment, never in the arguments; timeout `MAPX_UPLOAD_TIMEOUT_MIN`,
   30) writes it into the staging schema `upload_staging`, named by the new
   source id: geometry `geom` in EPSG:4326 (`-t_srs`, from `sourceSrs` when
   the file has no or a wrong coordinate system), made valid, promoted to
   multi, primary key `gid`. CSV: types detected, no geometry.
4. One transaction (statement timeout 15 minutes): `mapx_upload_publish()`
   checks the table (rows, the feature limit, one attribute with a value),
   counts invalid geometries, reads the extent and
   the geometry type, picks the first attribute of the view, and moves the
   table to `layers`; then the source (`readers` and editors: publishers;
   services `mx_download`, `gs_ws_b` from the flags) and the view
   (`readers` and editors: `self`; title, abstract = file name, attribute,
   geometry type and extent) are inserted, and the upload is marked done.
   Nothing is left half made or reported wrong: a failure drops the staging
   table.
5. The file is removed when the upload ends (done, failed, canceled).

At most two imports run at once. Before serving, the API marks the uploads
it was importing as `interrupted` and drops staging tables. Every hour, it
ends imports idle past twice the GDAL timeout plus 30 minutes (and queued
ones after a day), cancels uploads left receiving for a day, and removes
files older than an hour that no active upload needs. One API instance runs
imports: a second one would take the first one's imports for interrupted.

The view's first attribute (legacy scored them): a text column with 2–12
distinct values, else a numeric column with more than one value, else the
first column with a value; values read on the first 10 000 rows.

Not yet (legacy did it): a mail when a long import ends; image upload (with
the story editor).

## Upload manager

Toolbox → Sources → "Add a source layer" (publishers and admins of the open
project), the legacy uploader in the MapX 2 grammar (`web/src/uploads/`):

- **Datasets:** files dropped on the window or added with "Add files…";
  a shapefile's parts dropped together are one dataset, zipped in the
  browser (stored, CRC-32) since the API takes one file; a missing part is
  said on its card and can be dropped there. Each card: the source title,
  its files and sizes (and the total), what is wrong (format, size, a
  missing part), then settings: create a view, with its attribute (picked
  from the file's attributes when known, else typed, else left to the
  server), WMS, download, and the EPSG code (searched by code or name,
  `GET /api/epsg`) when the file's own is missing or wrong.
- **Sending** (`transport.ts`): created, then 8 MiB chunks read from the
  file as they go (nothing held whole in memory), with their progress
  (`XMLHttpRequest` upload events); a failed chunk is tried again after 1,
  3, 10 and 30 seconds, from the offset the server reports (a broken
  connection resumes); a refusal stops at once and is said on the card;
  cancel removes the upload on the server. One dataset at a time. A
  dataset's Send keeps its card ("Sent"); "Upload all" sends each and takes
  it off the list once the server has it (a failed one stays, to send
  again). Sending goes on when the window closes.
- **Then** the import is a server job: its end opens the notification
  panel, and the project's views list reloads with the new view.
- **Local views:** "Upload to the project" on a local view's card (publishers)
  opens the manager on it: its GeoJSON as the file, its title, its
  attributes to pick from, no coordinate system to give (WGS 84).

Checked live: a 137 MB GeoJSON through the app, one chunk cut on purpose,
sent in 5 s and imported in 20 s (`web/e2e/upload-manager.spec.ts` sends
20 MB in three chunks and a local view).

