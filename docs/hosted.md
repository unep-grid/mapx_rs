# Hosted files

Files that MapX keeps as they are and the map reads in byte ranges, instead
of converting them into PostGIS tables (D-20): PMTiles archives now, COG
rasters next (TODO item 5). Not an OGC service: the map of MapX is the
client.

## Storage

The object store of the stack (D-10, SeaweedFS in development; any S3
service in production), bucket `MAPX_S3_BUCKET` (`mapx`), through
`rust-s3` (D-12). The API reads `MAPX_S3_ENDPOINT`, `MAPX_S3_ACCESS_KEY`,
`MAPX_S3_SECRET_KEY` and `MAPX_S3_REGION` (`us-east-1`); unset, hosted files
are refused at upload (`unsupported_format`). The bucket is created when
missing.

| Item | Value |
|---|---|
| Key | `sources/<source id>/<sha256>.<ext>` |
| Immutable | a new file is a new key: the SHA-256 is its `ETag` |
| Exposed | never: the API reads the store, the browser reads the API |

## Upload

The upload routes and the upload manager of vector files
([uploads.md](uploads.md)): a `.pmtiles` file is accepted when the store is
set, up to `MAPX_UPLOAD_MAX_HOSTED_BYTES` (10 GiB; vector files keep their
200 MiB limit), without settings (no coordinate system, attribute, WMS or
download). The import, without GDAL:

1. The 127-byte header is checked (`crates/api/src/hosted/pmtiles.rs`):
   `PMTiles` version 3, every section within the file, zooms 0–30 in order,
   bounds in range, tiles of a type the map draws (`mvt`, `png`, `jpeg`,
   `webp`, `avif`).
2. The file is hashed (SHA-256, read in 1 MiB chunks) and stored under its
   key (multipart).
3. One transaction makes the source (type `pmtiles`, readers and editors
   `publishers`, as an uploaded vector source) and marks the upload done. It
   failing removes the stored object.

Error codes: `not_pmtiles`, `invalid_pmtiles`, `unsupported_tile_type`,
`storage` (the store refused it).

The source document:

```json
{ "meta": { "text": { "title": { "en": "Lakes" } },
            "spatial": { "bbox": { "lng_min": 6, "lat_min": 46, "lng_max": 7, "lat_max": 47 } } },
  "file": { "key": "sources/mx_…/…sha256….pmtiles", "size": 5000, "sha256": "…", "format": "pmtiles" },
  "pmtiles": { "tileType": "mvt", "minZoom": 0, "maxZoom": 14,
               "bounds": [6, 46, 7, 47], "center": [6.5, 46.5, 10], "tiles": 42 } }
```

The vector layers of the metadata (`vector_layers`, with the geometry of
tippecanoe `tilestats`) are kept on the source as `pmtiles.layers`: `[{id,
geometry, fields: {name: Number|String|Boolean}}]`; the directories are
read by the browser with the `pmtiles` library.

## Views (`vp`)

An upload makes a `vp` view (unless `createView` is false), its own
(`self`) as any uploaded view:

```json
{ "source": { "type": "pmtiles", "id": "mx_…", "layer": "lakes", "tileType": "mvt" },
  "geometry": { "type": "polygon", "extent": { "lng1": 6, "lat1": 46, "lng2": 7, "lat2": 47 } },
  "attribute": { "name": "depth", "type": "number" },
  "style": { "rules": […] } }
```

- `layer`: the first vector layer (null for raster tiles); `tileType` as
  the header says.
- The map (`web/src/views/view-types/vp.ts`) reads
  `pmtiles://…/api/projects/{p}/views/{v}/file`: a vector archive draws
  `layer` with the style of vector views (rules, nulls, zoom, custom
  layer), a raster archive its tiles (256 px).
- The style window of vector views styles it: the layer and the attribute
  are chosen among the layers and fields of the archive (the form answers
  them as `layers`), saved as `hosted: {layer, attribute}`; another layer or
  attribute starts from an empty style, under the rules sent with it (the window
  keeps them and says they were made for the former attribute, as for
  vector views). A layer whose geometry the metadata does not give is drawn
  as points and not styled, as a vector view of unknown geometry. No auto classes, attribute table,
  download or value summary: they read a PostGIS table.

## Reading

`GET|HEAD /projects/{p}/views/{v}/file`: the view readable in `p` (the rule
of its tiles), then one byte range of its source's file
(`crates/api/src/hosted/range.rs`): `bytes=a-b`, `bytes=a-` or `bytes=-n`,
at most 16 MiB; no range or several ranges: 400 `range_required`; past the
end: 416. `206` with `Content-Range`, `ETag` (the SHA-256) and the cache
policy of tiles.
