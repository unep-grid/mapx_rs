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
| `VITE_MAPX_TEST_HOOKS`   | unset                                     | `true`: `window.__mapx_map` in a production build |

Relative URLs resolve against the app origin; anything but http(s) is
refused at start.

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
no full download), downloads the 256 Noto Sans glyph ranges, writes a
`NOTICE`, and prints a summary ending in `basemap exit=<code>`. Without the
CLI it prints the command to run. Files go to `web/public/basemap/`:
git-ignored, excluded from docker build contexts, never committed. `vite
build` copies `public/` into `dist/`, so a local build includes them when
present.

Without the files the app still works: the `pmtiles` handler answers an empty
zoom-0 tile set, the glyph handler empty ranges, so the map shows its
background, no error is logged, and `data-basemap="missing"` marks the map
wrapper (`"ready"` once the archive answers). The e2e suite passes either way.

### Production hosting

Put the archive and the glyph folder on a public-read prefix of the S3 store
(for example `basemap/`, see [storage.md](storage.md)) or a CDN in front of
it, and point the two variables there. The host must answer range requests:
CORS allowing `GET`, `HEAD` and the `Range` header, exposing `Content-Range`,
`Content-Length` and `ETag`. Version the archive by file name (build date) so
it can be cached for long. Serving it through the API comes later.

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
switch, and the background and water colours equal the new tokens.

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
- Insert data layers below the basemap labels (`beforeId` `'water-label'`)
  so place names stay readable.
- Colours that follow the theme: subscribe like `MapView` (or `useTheme()`)
  and call `setPaintProperty`.

## Tests

`map/*.test.ts(x)` run in jsdom with MapLibre mocked (hash, config, style,
protocols, theme recolouring, lifecycle). `web/e2e/shell.spec.ts` runs the
real map in Chromium (SwiftShader WebGL) through the dev-build hook
`window.__mapx_map`; against a production build set
`VITE_MAPX_TEST_HOOKS=true`.
