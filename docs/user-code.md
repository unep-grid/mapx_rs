# User code: dashboard widgets and custom code views

Status: proposal, spiked in TODO 7b, decided at the go/no-go (TODO 8, D-23).

## Legacy (reference only, `_mapx/`)

- **Dashboard widget:**
  - Its code lives in `data.dashboard.widgets[].script`.
  - `new Function` evaluates it to `{onAdd, onData, onRemove}`, each called with the widget.
  - `widget.map` is the MapLibre instance.
  - `widget.modules` holds the libraries named in `data.dashboard.modules`, loaded by `modulesLoad`. Any `modules.<name>` found in the code is added too.
- **Custom code view (`cc`):**
  - Its code lives in `data.methods`.
  - `new Function` evaluates it to `{onInit, onClose}`, bound to a runtime holding `map`, `view`, the legend element and `addSource`/`addLayer`/`setLegend`.
- **Isolation:** neither has any. Both run in the app's origin with `window.mx` (helpers, `el()`, `moduleLoad`), the session, the DOM and the map.
- **Extensions:** `moduleLoad("extension", id)` loads the time-legend extensions (`cmems_time_map_legend`, `wms_time_map_legend`, `arco_time_map_legend`).

## Audit (prod, counts only)

Run with `scripts/legacy-user-code-audit.sh` (below).

### Volume and life

| kind | type | scripts | views | projects | loader | `modules.x` | helpers | `mx.` | map calls | network | DOM |
|---|---|---|---|---|---|---|---|---|---|---|---|
| widget | vt | 883 | 395 | 37 | 32 | 408 | 764 | 705 | 194 | 193 | 181 |
| widget | cc | 205 | 169 | 25 | 105 | 23 | 189 | 190 | 85 | 32 | 23 |
| widget | rt | 10 | 10 | 5 | 0 | 5 | 6 | 9 | 4 | 6 | 1 |
| cc methods | cc | 272 | 272 | 33 | 40 | 0 | 164 | 169 | 171 | 54 | 40 |

- **Size:** 1,370 scripts in 689 views of 55 projects.
- **Concentration:** the first project holds 32 % of these views (434 scripts), and the first ten hold 65 %.
- **Alive:** 88 % of these views were last changed in 2024 to 2026, and growth is steepest in 2025 and 2026. 2026 alone has 252 widget views (434 scripts) and 118 `cc` views. User code is a feature in active use, not a remnant.
- **Distinct shapes:**
  - The 1,098 widget scripts come down to 564 distinct shapes (17 used 5 times or more).
  - The 272 `cc` scripts come down to 136 shapes.
  - That is about 700 units to convert.

### Modules and extensions

| module | views | MapX 2.0 |
|---|---|---|
| highcharts (declared) | 89 | ECharts |
| extension (loaded) | 88 | built-in time widget of `vz` and time-enabled `rt` (TODO 7) |
| selectize / tom-select | 34 / 31 | built-in filter widget, or a guest kit select |
| echarts | 33 declared | ECharts in the sandbox |
| pmtiles (loaded) | 33 | `vp` view type |
| map_compare | 6 | built-in tool |
| csvjson, chroma-js, d3, nouislider, json-editor, d3-geo, topojson | 4 or fewer each | guest kit |

Extensions: `arco_time_map_legend` 38 views in 7 projects,
`wms_time_map_legend` 31 in 2, `cmems_time_map_legend` 19 in 3.

### API surface actually used

- **`mx.helpers`: 27 functions.** Ranked by views:
  - `el` 130; `moduleLoad` 121 (extensions, pmtiles, tom-select); `getViewLegend` 87; `objToParams` 51; `getApiUrl` 22; `modal` 21; `getLayerNamesByPrefix` 16; `elAuto` 11.
  - The other 19 are used in 5 views or fewer each.
- **Map: 36 methods.** Ranked by views:
  - Filters: `setFilter` 168 and `getFilter` 166.
  - Layers and sources: `getLayer` 166, `addLayer` 150, `addSource` 140, `removeSource` 139, `getSource` 135, `removeLayer` 133.
  - Events: `on` 81, `off` 78.
  - Then: `setPaintProperty` 37, `fire` 30, `flyTo` 28, `queryRenderedFeatures` 13, `unproject` 12, `once` 12, `project` 10, `fitBounds` 9, `getCanvas` 7.
  - The other 18 are used in 6 views or fewer each.
- **Network: 74 hosts.** These are UNEP/GRID services (datacore, owncloud, geoessential, …), S3 buckets, partner GeoServers and ArcGIS, Copernicus WMTS, Resource Watch, the legacy MapX API (`api.mapx.org`, `www.mapx.org`), and CDNs serving libraries at run time (jsdelivr, cdnjs, unpkg, rawgit).

## Proposal

User code is alive and its surface is small, so the proposal is to keep it in a sandbox. The legacy `new Function` path is never ported.

- **One RPC layer** (`web/src/sdk/`), used in both directions:
  - SDK: a host page drives MapX in an iframe.
  - Inverse SDK: MapX hosts the user code in an iframe that drives MapX through the API.
- **Origin:** the user code runs in an iframe on a **separate origin** (for example `widgets.<domain>`, sandboxed with `allow-scripts allow-same-origin` there). It is not given an opaque `null` origin, because partner services check `Origin` for CORS: `null` would break calls that work today. The separate origin keeps the session, the app's DOM and its storage out of reach.
- **Network:**
  - Each widget declares the hosts it calls.
  - The sandbox page gets them as its CSP `connect-src`, `img-src` and `frame-src`.
  - Publishers see the list. Admins can block a host.
  - Libraries are vendored; there are no CDN script loads.
- **Legacy shim in the guest kit**, so most scripts need light edits rather than rewrites:
  - **`mx.helpers` subset:** `el`, `elAuto`, `svg`, `objToParams`, `modal` (opens a library window through the host), `getViewLegend` (the card's legend slot), `getApiUrl` (the v2 API through the host), `moduleLoad` (the vendored allow-list, the extensions mapped to built-ins).
  - **A `map` proxy limited to the view.** Reads (`getLayer`, `getSource`, `getFilter`, `getStyle`, camera, `project`/`unproject`) answer synchronously from a mirror the host keeps up to date. Writes (`add`/`remove` layer and source, `setFilter`, `setPaintProperty`, `flyTo`, `fitBounds`) are sent to the host, which prefixes the ids and removes them with the view. Events (`on`/`off`/`once`, map clicks with rendered features) are forwarded.
  - **Not supported:** `fire` and `getCanvas`. These scripts are flagged for conversion.
- **Libraries:**
  - ECharts, d3, d3-geo, topojson, chroma and a CSV parser are vendored.
  - Highcharts code is converted to ECharts.
  - selectize, tom-select and nouislider are replaced by guest kit controls.
- **Not in the sandbox:** custom WebGL layers are built-in view types (`vr`, `vz`).

**Migration:**
- **Built-in widgets first:** time (88 views), filter (selects and `setFilter`), chart.
- **Offline batch per shape (about 700):** run on the shim; if it fails, an agent converts it. The result is stored as a new view version and the original is kept.
- **Checks:** each result is run headless and marked `converted`, `needs_review` or `failed`.
- **Not converted:** the widget shows "needs migration" and never runs the old code.
- **Order:** the first project (32 %) goes first, with its team.
- **LLM services:** sending prod code to one needs the user's explicit OK.

**Go criteria:**
- **Isolation tests:** the guest can't reach the session, cookies, the app's DOM or storage, or a host it did not declare.
- **Speed:** RPC p95 under 5 ms.
- **Leaks:** no iframe or listener leak after 20 open/close cycles.
- **Shim:** at least 50 % of shapes run unchanged on it; after conversion, at least 80 % are converted or flagged for review.
- **Visual check:** the three hand-checked widgets look the same as in legacy, in the 8 themes.

**No-go:** built-in widgets plus a declarative ECharts widget only; the 689
views are listed by project for a manual rebuild. The audit makes this costly:
the code is recent and still growing.

## Audit script

`scripts/legacy-user-code-audit.sh <out_dir> [psql args...]` runs every audit query.

- **Safety:** each query runs in a read-only transaction, and only counts are output, never code.
- **Output:** one CSV per query in `<out_dir>`.
- **Projects:** ids are replaced by a rank unless `PROJECT_IDS=1`.
- **Connection:** `PSQL` sets the psql command line, for example `docker exec -i <container> psql -U <user> -d <db>`.

| file | content |
|---|---|
| `01_code_by_kind_and_deps` | scripts, views and projects by kind and type, with each dependency |
| `02_modules_declared_and_loaded` | modules, by views |
| `03_extensions` | time-legend extensions, by views and projects |
| `04_script_shapes` | distinct scripts once whitespace and comments are stripped, by kind |
| `05_helpers` | `mx.helpers` functions, by direct calls and destructuring |
| `06_map_methods` | calls on a `map` object (`Array.map` left out) |
| `07_projects` | concentration by project |
| `08_age` | year of last change |
| `09_hosts` | hosts named in URL literals |

