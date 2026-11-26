# Third-party notices

Shipped at the root of the web build (`dist/THIRD_PARTY_NOTICES.md`).

## MapX style (mapx-style)

The MapX map style in `web/src/mapx-style/` is a TypeScript port of
mapx-style (https://github.com/unep-grid/mapx-style) and remains under its
MIT licence; its themes and style JSON are used as data. The combined work is
distributed under GPL-3.0-or-later.

```
MIT License

Copyright (c) 2026 UNEP/GRID-Geneva

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## shadcn/ui

Components in `web/src/components/ui/` are adapted from the shadcn/ui registry
(https://ui.shadcn.com, https://github.com/shadcn-ui/ui) and remain under its
MIT licence. Each file carries `SPDX-License-Identifier: MIT` and a provenance
line. The combined work is distributed under GPL-3.0-or-later (see
`/LICENSE`); MIT is compatible with it.

```
MIT License

Copyright (c) 2023 shadcn

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Basemap data and fonts

The basemap is not part of the build: it is read at runtime from a PMTiles
archive and glyph files hosted by the MapX operator (`docs/map.md`).

- Map data © OpenStreetMap contributors, Open Database License 1.0
  (https://www.openstreetmap.org/copyright), in the Protomaps basemap schema
  (https://protomaps.com). The map shows this attribution.
- Glyphs: Noto Sans, SIL Open Font License 1.1 (https://openfontlicense.org),
  from https://github.com/protomaps/basemaps-assets; its copyright notice
  (The Noto Project Authors) and the licence text are hosted next to the
  glyphs as `fonts/OFL.txt`.
