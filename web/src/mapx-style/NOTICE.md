# MapX style (port of mapx-style)

This directory is a TypeScript port of the MapX style engine
[`mapx-style`](https://github.com/unep-grid/mapx-style)
(`packages/theme-core`, version 0.9.0, commit 0dc5c9e, 2026-09-08),
adapted to MapLibre GL JS 6. See D-14 in `docs/decisions.md`.

Copyright (c) 2026 UNEP/GRID-Geneva. Released under the MIT licence:

> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

## Files

| Here | Upstream | Change |
|---|---|---|
| `style.json`, `themes/*.json` | `src/style/style.json`, `src/themes/*.json` | Copied verbatim (data). |
| `color.ts` | chroma-js calls | Typed `rgb()` / `rgba()` parsing; the only formats the themes use. |
| `themes.ts` | `theme_registry.js` | Typed registry. |
| `css.ts` | `css_resolver.js` | Returns variables, applied to any element instead of a global `* {}` rule. |
| `layers.ts` | `layer_resolver.js` | Typed, same mapping. |
| `assets.ts` | `theme_assets.js`, `config.js` | Base URL passed in, no global default. |
| `language.ts` | `MapxStyle` language methods | Same expressions. |
| `style.ts` | `build_style.js`, `getStyle` | DEM sources use MapLibre's native terrarium `raster-dem`; contours (maplibre-contour) left out. |
| `MapxStyle.ts` | `mapx_style.js` | MapLibre 6: no RTL text plugin (native shaping), globe projection; sprite index helpers left for authoring. |

Not ported yet: contours and topography (need maplibre-contour), symbol
picker and sprite index helpers (authoring, M5), the debug style.

Keep both copies in sync: fixes made here should go upstream.
