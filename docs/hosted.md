# Hosted files

Files that MapX keeps as they are and the map reads in byte ranges, instead
of converting them into PostGIS tables (D-20): PMTiles archives and GeoTIFF
rasters (stored as COG, D-21). Not an OGC service: the map of MapX is the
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

## Rasters (`cog` sources, `vr` views)

A GeoTIFF (`.tif`, `.tiff`) is a hosted file too, within the same size
limit. The import (`crates/api/src/upload/hosted.rs`, `raster.rs`):

1. `gdalinfo -json -if GTiff` (the safe configuration of vector files):
   georeferenced, at most 16 bands, of a type the map reads (`Byte` to
   `Float64`). Codes: `not_raster` (not read, or no coordinates),
   `not_georeferenced`, `too_many_bands`, `unsupported_raster`.
2. `gdal_translate -of COG` to a Web Mercator tiling
   (`TILING_SCHEME=GoogleMapsCompatible`, 256 px blocks, DEFLATE with a
   predictor, bilinear overviews): every overview is a zoom of the map, so
   a tile reads few blocks. Progress (5–75 %) comes from GDAL's output.
   Failure: `conversion`.
3. Band statistics and histograms of the COG (`-approx_stats -hist`), then the store and the
   source as for PMTiles; the local COG is removed.

The source keeps `cog: {bands: [{type, interp, nodata, min, max, mean,
std, hist: {min, max, counts}}], zoom}` (`hist`: the 256 bins of
`gdalinfo -hist` summed down to 64) and the extent; its view `vr` has the
source `{type: "cog", id}`, the extent and a style. A mode says how it is
drawn; every part is kept whatever the mode (switching back finds it):

```json
{ "mode": "continuous", "band": 1, "min": 7.4, "max": 92.8, "palette": "viridis",
  "reverse": false, "log": false, "fade": null, "nodata": null, "opacity": 1,
  "rgb": { "bands": [1, 2, 3], "min": 0, "max": 255 },
  "hillshade": { "azimuth": 315, "altitude": 45, "z": 1, "multi": false, "blend": false } }
```

| Mode | Draws |
|---|---|
| `continuous` | `band` through the ramp (`palette`, `min`–`max`, `reverse`, `log`, `fade`) |
| `rgb` | three bands as red, green, blue over one stretch (`rgb.min`–`rgb.max`, bytes 0–255 as they are) |
| `hillshade` | the relief of `band`, an elevation in metres: grey, or the ramp's colours shaded (`blend`) |

- First style: red, green and blue bytes are drawn as an image
  (`rgb`); else band 1 over the mean ± 2 standard deviations (within its
  range), `viridis`. A style stored before the modes (`mode: "band"`)
  reads as `continuous`.
- Palettes are those of `@fxi/zartigl` (one source for rasters and zartigl
  views); `fade` makes the ends of the ramp transparent; `log` needs a
  minimum above zero; `nodata` adds a value not drawn to the file's own
  (an image: a pixel whose three bands are it). The API checks every key
  (`view_edit/raster_style.rs`, `bad_style`).
- Relief: Horn's gradients over the window read one pixel wider, metres
  on the ground (Web Mercator pixels shrunk by the cosine of the
  latitude), times `z`; the sun at `azimuth` (clockwise from north) and
  `altitude`, or (`multi`) averaged from 225°, 270°, 315° and 360°.
  Values are read bilinear (no steps when zoomed in), or nearest when the
  file or the style has a nodata (a gap would blend into the terrain).
- The map (`web/src/views/view-types/vr.ts`) draws a raster source of
  `cog://<file URL>/{z}/{x}/{y}?<what the mode draws>` tiles: a part the
  mode does not read keeps the tiles. The protocol (`map/cog-protocol.ts`)
  sends each tile to one of two workers (`map/cog.worker.ts`): `geotiff`
  reads the part of the tile the file covers from the overview of its zoom
  in byte ranges of the file route below, it is coloured (`rampBytes`) or
  shaded and encoded as a PNG; nothing of it runs on the page. The opacity
  is a paint property: changing it keeps the tiles.
- The card shows the ramp and the ends of the domain when the band goes
  through the ramp. The style window (`views/RasterStyleWindow.tsx`) has
  the frame of the vector one: the mode (Colours, Image with three bands
  or more, Relief), then its sections — Values (the band's histogram
  painted in the colours its values get, the domain marked; mean ± 2σ or
  full range), Colours, Bands and Stretch (true or false colour from the
  bands' interpretations), Light — and Display and Advanced (the style as
  JSON), live on the map before saving.
- Later modes, in the same style: a single colour or mask, classes
  (with the auto style of vector views), categories of values.

## Reading

`GET|HEAD /projects/{p}/views/{v}/file`: the view readable in `p` (the rule
of its tiles), then one byte range of its source's file
(`crates/api/src/hosted/range.rs`): `bytes=a-b`, `bytes=a-` or `bytes=-n`,
at most 16 MiB; no range or several ranges: 400 `range_required`; past the
end: 416. `206` with `Content-Range`, `ETag` (the SHA-256) and the cache
policy of tiles.
