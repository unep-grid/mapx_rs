# Map

The map is the centre of the app: one MapLibre GL map fills the page at `/`,
and the menu bar, side panels and toolbox float over it (layout:
[design.md, "Layout"](design.md#layout)). Code: `web/src/map/`.

| File                       | Role                                                             |
| -------------------------- | ---------------------------------------------------------------- |
| `MapView.tsx`              | Creates the map once; theme, URL hash, attribution. Lazy chunk   |
| `context.ts`               | `MapContext` and `useMap()`: the map for other features          |
| `style.ts`                 | Basemap style from the `map` tokens; `mapPaint()` colour table   |
| `protocols.ts`             | `pmtiles://` and `mapx-glyphs://` handlers, tolerant of misses   |
| `config.ts`                | Basemap URLs from the build environment                          |
| `hash.ts`                  | `#map=` parse and format                                         |

MapLibre (`maplibre-gl`, BSD-3-Clause) and `pmtiles` (BSD-3-Clause) live in
the `MapView` chunk, loaded after the shell paints; the gallery never loads
them. The MapLibre worker is its own asset (`setWorkerUrl`).

## Basemap

Decision: **decision-14, "Protomaps PMTiles basemap, self-hosted,
token-driven style"** (`backlog decision view decision-14`).

- Data: Protomaps basemap schema built from OpenStreetMap (ODbL 1.0). The
  map shows "© OpenStreetMap contributors · Protomaps" at all times.
- One PMTiles archive, read with HTTP range requests through the `pmtiles`
  protocol. No tile server, no third-party host, no key.
- Glyphs: Noto Sans Regular PBF ranges (SIL OFL 1.1), self-hosted. No sprite.
- Style: `web/src/map/style.ts`, written for MapX: background (land),
  landcover and vegetation, water (areas and rivers), buildings (zoom 14+),
  region and country boundaries, roads (casing and fill for highways, major
  and minor roads), water, locality and country labels.

### Configuration

Build-time Vite variables (`web/src/vite-env.d.ts`):

| Variable                 | Default                                   | Meaning                         |
| ------------------------ | ----------------------------------------- | ------------------------------- |
| `VITE_MAPX_BASEMAP_URL`  | `/basemap/world.pmtiles`                  | PMTiles archive                 |
| `VITE_MAPX_GLYPHS_URL`   | `/basemap/fonts/{fontstack}/{range}.pbf`  | glyph template (both placeholders required) |

Relative URLs resolve against the app origin; anything but http(s) is
refused at start. The docker `app` image takes them as build arguments
(`docker/app/Dockerfile`, from `MAPX_BASEMAP_URL` and `MAPX_GLYPHS_URL` in
`docker/compose.yml`); empty means `/basemap/` of the app.

### Development files

```sh
npm run basemap:fetch                                    # zoom 0-6 world, ~45 MB, + glyphs
MAPX_BASEMAP_MAXZOOM=4 npm run basemap:fetch             # smaller
MAPX_BASEMAP_BUILD=20261120 npm run basemap:fetch        # a given daily build
```

`scripts/basemap-fetch.sh` needs the `pmtiles` CLI
([go-pmtiles](https://github.com/protomaps/go-pmtiles)) and curl. It takes the
newest Protomaps daily build (`https://build.protomaps.com/<YYYYMMDD>.pmtiles`),
extracts the zoom range with `pmtiles extract … --maxzoom=<n>` (range requests,
no full download), downloads the 256 Noto Sans glyph ranges and the font licence
(`fonts/OFL.txt`: Noto copyright and the full SIL OFL 1.1 text, which the
OFL requires next to every copy), writes a `NOTICE`, and prints a summary
ending in `basemap exit=<code>`. Without the CLI it prints the command to
run.

Files go to `.basemap/` at the repository root: git-ignored, docker-ignored,
never committed, and outside `web/public/`, so `vite build` never copies
them (`scripts/web-build-check.mts`, a gate step, fails a build holding
`basemap/`). They are served at `/basemap/`:

- `npm run dev` / `vite preview`: a Vite middleware
  (`web/vite/basemap-server.ts`) with range requests, `ETag`, HEAD, 416, and a
  404 (never the app page) for a missing file. `MAPX_BASEMAP_DIR` points it
  at another folder.
- docker stack: `docker/compose.yml` mounts `.basemap/` read-only into the
  `app` container at `/usr/share/nginx/html/basemap`; `docker/app/nginx.conf`
  serves it (nginx answers `Range` on static files) and returns 404 for a
  missing file. Run `npm run basemap:fetch` before `npm run stack:up`, or
  Docker creates an empty `.basemap/`. Manual check after a stack rebuild:
  `curl -sI -H 'Range: bytes=0-126' http://app.mapx.rs/basemap/world.pmtiles`
  answers `206` with `Content-Range`, and `/basemap/nope.pmtiles` answers 404.

Without the files the app still works: the `pmtiles` handler answers an empty
zoom-0 tile set, the glyph handler empty ranges, so the map shows its
background, no error is logged, and `data-basemap="missing"` marks the map
wrapper (`"ready"` once the archive answers). The browser still logs the
404 of the missing file itself.

### Production hosting

Put the archive and the glyph folder, `fonts/OFL.txt` included, on a public-read prefix of the S3 store
(for example `basemap/`, see [storage.md](storage.md)) or a CDN in front of
it, and point the two variables there. The host must answer range requests:
CORS allowing `GET`, `HEAD` and the `Range` header, exposing `Content-Range`,
`Content-Length` and `ETag`. Version the archive by file name (build date) so
it can be cached for long. Serving it through the API comes later.

The MapLibre worker is emitted as `assets/maplibre-gl-worker-<hash>.js`
(`web/vite.config.ts`): a `.mjs` file would get `application/octet-stream`
from nginx's default types, and browsers refuse such a module worker. The
build check fails on any `.mjs` file.

## URL hash

`#map=<zoom>/<lat>/<lng>[/<bearing>[/<pitch>]]`, e.g. `#map=9/46.204/6.143`.

- Zoom with two decimals; coordinate decimals grow with zoom (about one
  screen pixel); longitude wrapped to −180…180; bearing and pitch only when
  not zero.
- Other `&`-separated hash entries are kept (`#view=abc&map=…`).
- Read on load; an absent or invalid value (out of range, not a plain
  decimal, wrong count) gives the default view (`2/20/10`).
- Written on `moveend` with `history.replaceState` (no history entry per
  move). Editing the hash by hand moves the map (`hashchange`).

## Theme

`MapView` subscribes to the theme controller. On a switch it applies
`mapPaint(tokens.map)` with `setPaintProperty` on the existing layers: no
`setStyle`, no new map, no reload. `style.test.ts` checks that this table
covers exactly the colour paint of the style, so a layer added to the style
without a token fails the test. The e2e test (`web/e2e/shell.spec.ts`) checks
that the map instance stays the same, no `load` or `style.load` follows the
switch, the background and water paint equal the new tokens, and the drawn
water pixel changes to the new colour.

## Adding layers (views, tools)

Use the map from context; it is null until the chunk has loaded:

```tsx
import { useMap } from '@/map/context';
import { useTheme } from '@/theme/useTheme';

function ForestLayer() {
  const map = useMap();
  const { tokens } = useTheme();
  useEffect(() => {
    if (!map) return;
    const add = () => {
      map.addSource('forest', { type: 'vector', url: '…' });
      map.addLayer({ id: 'forest', type: 'fill', source: 'forest', 'source-layer': 'forest', paint: { 'fill-color': tokens.chart[2] } });
    };
    if (map.isStyleLoaded()) add();
    else map.once('style.load', add);
    return () => {
      if (map.getLayer('forest')) map.removeLayer('forest');
      if (map.getSource('forest')) map.removeSource('forest');
    };
  }, [map]); // recolour on theme change: see below
  return null;
}
```

- Never call `setStyle`: it would drop every other feature's layers.
- `isStyleLoaded()` is also false while tiles load, so `once('style.load')`
  may never fire after it; `getStyle()` is undefined only until the style
  has loaded, which is the safer test.
- The views panel does all of this for its placeholder layers:
  `web/src/views/map-layers.ts`, see [views.md](views.md).
- Insert data layers below the basemap labels (`beforeId` `'water-label'`)
  so place names stay readable.
- Colours that follow the theme: subscribe like `MapView` (or `useTheme()`)
  and call `setPaintProperty`.

## Tests

`map/*.test.ts(x)` run in jsdom with MapLibre mocked (hash, config, style,
protocols, theme recolouring, lifecycle, basemap status under StrictMode).

`web/e2e/shell.spec.ts` runs the real map in Chromium (SwiftShader WebGL).
Playwright starts Vite with `--mode e2e`: only that mode (and unit tests)
sets the hook `window.__mapx_map`; any other build drops it, which the build
check verifies. The basemap is a fixture generated at test time
(`web/e2e/lib/basemap-fixture.ts`: made-up features in the Protomaps layers,
tiled with geojson-vt and vt-pbf, written as a 4 KB PMTiles v3 archive into
a temporary folder served at `/basemap/`). The spec checks that the fixture
sea is drawn under the centre (`queryRenderedFeatures` and the canvas pixel)
before and after a theme switch, and separately that a 404 archive leaves a
usable map without errors.
