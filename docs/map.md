# Map

The map is the centre of MapX: one MapLibre GL map fills the app and every
panel floats over it (board `_design_ref/mapx_contact_05_layout.png`). Its
basemap is the MapX style (D-14 in [decisions](decisions.md)). Code:
`web/src/map/` (the map in the app) and `web/src/mapx-style/` (the style).

## MapX style

`web/src/mapx-style/` is a TypeScript port of
[mapx-style](https://github.com/unep-grid/mapx-style) (MIT, UNEP/GRID-Geneva),
adapted to MapLibre GL JS 6. Its `NOTICE.md` lists each ported file and what
changed. In short:

| Module | Role |
|---|---|
| `themes/*.json`, `themes.ts` | The eight built-in themes: classic, color, tree, water × light, dark. Each holds the interface colours (`mx_ui_*`) and the map colours (`mx_map_*`). |
| `css.ts` | Interface colours as `--mx_ui_*` CSS variables. |
| `layers.ts` | Theme colours → paint and layout of the style layers. |
| `style.json`, `style.ts`, `assets.ts` | The MapLibre style resolved for an asset base. |
| `language.ts` | Label language expressions. |
| `MapxStyle.ts` | Drives one map: theme, language, boundaries, mask, hillshade, terrain, satellite, globe. |
| `protocol.ts` | `pmtiles://` for MapLibre, registered once per page. |

The JSON files are copied verbatim from upstream so they stay easy to sync;
MapLibre 6 adaptations live in code:

- no RTL text plugin: MapLibre 6 shapes Arabic and bidirectional text
  itself. Upstream 0.9.0 still loads `mapbox-gl-rtl-text` from unpkg with
  the MapLibre 5 signature; with MapLibre 6 that load is eager and replaces
  the native shaping (to report upstream);
- terrain and hillshade read the Mapterhorn terrarium tiles natively
  (`raster-dem`); contours, which need maplibre-contour, are left out;
- the globe toggle uses `setProjection({ type: 'globe' })`.

## Assets

The style reads everything from the MapX asset store, through the S3 proxy of
the MapX API (`/s3/*`), which adds the header the HCP store requires for
public objects (`Authorization: AWS all_users:`):

| Path under the base | Content |
|---|---|
| `layers/protomaps_basemap__v0.pmtiles` | World basemap (OpenStreetMap, Protomaps schema) |
| `layers/mapx_borders__v2.pmtiles` | UN Geospatial boundaries and country labels |
| `layers/bathymetry__v0.pmtiles` | GEBCO bathymetry |
| `layers/wmo_borders__v0.pmtiles` | WMO boundaries (optional set) |
| `style/v1/glyphs/{fontstack}/{range}.pbf` | Label glyphs |
| `style/v1/sprites/…` | Icons and fill patterns |
| `masks/un_2020_countries_mask__v0.geojson` | Mask for place labels |

The base is a build-time variable:

| Variable | Default | Meaning |
|---|---|---|
| `VITE_MAPX_ASSET_BASE_URL` | `https://api.mapx.org/s3` | S3 proxy serving the paths above |

Docker: the stack builds the app against its own API proxy,
`http://api.mapx.rs/s3`; set `MAPX_ASSET_BASE_URL` in the environment of
`npm run stack:up` to change it (empty = `https://api.mapx.org/s3`).

### The API proxy

The MapX 2.0 API serves `GET`/`HEAD /s3/{prefix}/{key}` from the store at
`MAPX_S3_PROXY_BASE_URL` (stack default: the MapX HCP store,
`https://mapx.unepgrid.s3.unige.ch/mapx`; unset = 503). Code:
`crates/api/src/s3.rs`.

- Prefixes `style`, `layers`, `masks`, `maps` only; the bare prefix, empty,
  dot and backslash segments are refused before any request to the store.
- The store gets `Authorization: AWS all_users:` and only the client range
  and conditional headers (no content negotiation); query strings are
  dropped; redirects are not followed. The base URL may not carry
  credentials, a query or a fragment.
- 200, 206, 304, 404, 412 and 416 pass through; any other store answer is
  502. Content, range, validator and `Vary` headers pass back. The store
  `no-store` is replaced: `public, max-age=3600` for content and 304,
  `max-age=60` for 404, `no-store` for 412 and 416.
- At most 256 transfers in flight (more answer 503). Each has a 5-minute
  deadline, kept even when the client stops reading, and a 30-second read
  timeout; a cut transfer ends with an error, never as a short body.
- CORS: any origin may read (public data, no credentials); preflight allows
  the range and conditional headers. The basemap
is never stored in the app, in git, or in the user-data store (D-10).

Other hosts the style may reach: `tiles.mapterhorn.com` (terrain, hillshade)
and `tiles.maps.eox.at` (satellite imagery, only when switched on). The
`style.ts` constant `THIRD_PARTY_TILE_HOSTS` lists them; the e2e tests fail
on any other host.

## Themes

The theme controller (`web/src/theme/controller.ts`) holds a theme id, or
`system` (color_light or color_dark after the OS), stored in
`localStorage` under `mapx:theme`. Applying a theme sets attributes on
`<html>`:

- `data-mx-theme="<id>"` selects its block of `--mx_ui_*` variables in
  `web/src/theme/themes.css`, generated from the theme JSONs
  (`npm run tokens -w web`; a test fails when it drifts);
- `data-theme="light|dark"` drives Tailwind's `dark:` variant.

The map listens to the controller and calls `MapxStyle.setTheme`, which
updates paint and layout properties in place: no `setStyle`, no new map.
The map controls' dark, vegetation and water toggles flip one flag of the
current theme (board 06): for example color_light with "dark" gives
color_dark, and color_light without "water" gives tree_light.

## Language

Map labels follow the interface language, live: `MapView` calls
`MapxStyle.setLanguage(lang)`, which sets `text-field` on every label layer
to the requested name, then English, then the native name (both the
Protomaps `name:fr` and the UN borders `name_fr` fields).

## Boundaries and mask

UN Geospatial boundaries are shown by default; `setBoundaryType` switches to
WMO, OpenStreetMap or none (one set at a time). Place labels inside the UN
countries mask are hidden, as in MapX.

## Position in the URL

The camera lives in the hash, `#map=<zoom>/<lat>/<lng>[/<bearing>/<pitch>]`,
written on `moveend` with `replaceState` and restored on load
(`web/src/map/hash.ts`). An invalid hash falls back to the default view.

## Adding layers

Features reach the map with `useMap()` (the MapLibre map) and
`useMapStyle()` (the `MapxStyle`), both from `web/src/map/context.ts`. View
layers are inserted before the `mxlayers` anchor layer, under the basemap
labels. Views: [views.md](views.md).

## Attribution

One line at the bottom right (board 05): `© UNEP/GRID MapX`, then each
source's credit as declared in the style (OpenStreetMap, UN Geospatial,
GEBCO, Mapterhorn; EOX when satellite is on). Credits are parsed into text
and link, never injected as HTML (`web/src/map/attribution.ts`).

## Tests

Unit tests cover the port (themes, colours, style validity against the
MapLibre style spec, layer ids, language, `MapxStyle` on a fake map) and
`MapView`. The e2e suite answers the asset base offline with a generated
PMTiles archive (`web/e2e/lib/assets.ts`) and checks requests, language,
theme toggles, persistence and boundaries (`web/e2e/map.spec.ts`).
`MAPX_E2E_LIVE=1 npm run e2e -w web -- map` also checks the real basemap
against `https://api.mapx.org/s3`.
