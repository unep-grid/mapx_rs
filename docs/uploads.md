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
| `POST /projects/{p}/uploads` | starts an upload: `{ filename, size, title?, language?, sourceSrs?, enableDownload?, enableWms? }` → 201 and the upload |
| `PATCH /projects/{p}/uploads/{u}` | appends bytes at `Upload-Offset` (header) → the upload; the last byte starts the import |
| `GET /projects/{p}/uploads/{u}` | the upload: state, progress, messages, ids of what it made |
| `GET /projects/{p}/uploads` | the caller's uploads of the last 24 hours, newest first |
| `DELETE /projects/{p}/uploads/{u}` | cancels it and removes its file (409 while importing) |

An upload as answered:

```json
{ "id": "…32 hex…", "filename": "rivers.gpkg", "size": 1048576, "offset": 1048576,
  "state": "done", "progress": 100,
  "messages": [{ "level": "warning", "code": "invalid_geometries", "count": 3 }],
  "sourceId": "mx_…", "viewId": "MX-…", "error": null }
```

- `state`: `receiving` → `queued` → `importing` → `done`, or `failed`,
  `canceled`. `progress` is 0–100 for the conversion.
- Resume: after a broken connection, `GET` gives `offset`; send the rest
  from there. A `PATCH` at another offset answers 409 with the current
  upload (its `offset`), one at a time per upload (409 `busy`).
- A chunk is at most 16 MiB; the whole file at most `MAPX_UPLOAD_MAX_BYTES`
  (200 MiB, as legacy). More than announced: 413.
- Refusals on `POST` (422, `fields`): `filename` (`unsupported_format`),
  `size` (`invalid`, or 413 `too_large`), `sourceSrs` (`invalid`), `title`,
  `language`.
- `error` (state `failed`) is a code with an optional `detail` (GDAL's own
  text): `no_layer`, `no_crs` (give `sourceSrs`), `no_rows`,
  `no_attribute`, `no_geometry`, `conversion`, `timeout`, `interrupted` (the API stopped).
- Warning codes: `invalid_geometries` (`count`, kept, as legacy),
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
with its `.dbf`, `.shx`, `.prj`).

## Pipeline

1. The file is written under `MAPX_UPLOAD_DIR` (one file per upload).
2. `ogrinfo -json` lists the layers; the first one with features is read.
3. `ogr2ogr` (spawned without a shell, the database password in the
   environment, never in the arguments; timeout `MAPX_UPLOAD_TIMEOUT_MIN`,
   30) writes it into the staging schema `upload_staging`, named by the new
   source id: geometry `geom` in EPSG:4326 (`-t_srs`, from `sourceSrs` when
   the file has no or a wrong coordinate system), made valid, promoted to
   multi, primary key `gid`. CSV: types detected, no geometry.
4. One transaction: `mapx_upload_publish()` checks the table (rows, one
   attribute with a value), counts invalid geometries, reads the extent and
   the geometry type, picks the first attribute of the view, and moves the
   table to `layers`; then the source (`readers` and editors: publishers;
   services `mx_download`, `gs_ws_b` from the flags) and the view
   (`readers` and editors: `self`; title, abstract = file name, attribute,
   geometry type and extent) are inserted. Nothing is left half made: a
   failure drops the staging table.
5. The file is removed when the upload ends (done, failed, canceled).

At most two imports run at once. At start and every hour, the API marks
uploads it was running as `interrupted`, drops their staging tables and
removes files of ended or day-old uploads. One API instance runs imports (a second one would take the first one's imports for interrupted).

The view's first attribute (legacy scored them): a text column with 2–12
distinct values, else a numeric column with more than one value, else the
first column with a value; values read on the first 10 000 rows.

Not yet (legacy did it): a mail when a long import ends; image upload (with
the story editor).
