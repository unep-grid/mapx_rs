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

## Audit (counts only)

Prod, modules declared in dashboards or loaded from code (views):

| module | views | MapX 2.0 |
|---|---|---|
| highcharts (declared) | 89 | ECharts (built-in chart widget, or in the sandbox) |
| extension (loaded) | 88 | built-in time widget of `vz` and time-enabled `rt` (TODO 7) |
| selectize / tom-select | 34 / 31 | built-in filter widget, or a guest kit select |
| echarts | 33 declared, 3 loaded | ECharts in the sandbox |
| pmtiles (loaded) | 33 | `vp` view type |
| map_compare | 8 | built-in tool |
| csvjson, chroma-js, d3, nouislider, json-editor, d3-geo, topojson | 8 or fewer each | guest kit, or conversion |

Prod extensions: `arco_time_map_legend` 38 views in 7 projects,
`wms_time_map_legend` 31 in 2, `cmems_time_map_legend` 19 in 3.

Prod code by kind and type. The `map` column also counts `Array.map`, so it
overstates map access; `06_map_methods` counts the real calls.

| kind | type | scripts | views | projects | loader | `modules.x` | helpers | `mx.` | map | network | DOM |
|---|---|---|---|---|---|---|---|---|---|---|---|
| widget | vt | 883 | 395 | 37 | 32 | 408 | 764 | 705 | 464 | 193 | 181 |
| widget | cc | 205 | 169 | 25 | 105 | 23 | 189 | 190 | 189 | 32 | 23 |
| widget | rt | 10 | 10 | 5 | 0 | 5 | 6 | 9 | 8 | 6 | 1 |
| cc methods | cc | 272 | 272 | 33 | 40 | 0 | 164 | 169 | 197 | 54 | 40 |

**Reading:**
- **Size:** about 1,370 scripts in fewer than about 850 views. The code is concentrated in a few dozen projects (at most 37 per kind).
- **Copy-paste is weaker than the local dump suggested.** The 1,098 widget scripts come down to **564 distinct shapes**, and only 17 shapes are used 5 times or more. Conversion is about 560 widget shapes plus 272 `cc` scripts: a batch for agents, with automatic checks, not a manual job.
- **Helpers are the real coupling:** `mx.helpers` or `mx.` appears in about 80 % of scripts. The guest kit is defined by the helpers actually used (`05_helpers`).
- **Network:** about 285 scripts touch the network. The sandbox CSP can't be closed by default. Requests go through the host (allow-listed hosts, `09_hosts`), or `connect-src` gets a per-project list.

Local anonymised dump (832 views, older than the extensions): 129 widget
scripts in 51 views, plus 17 `cc` views; 37 shapes. The audit script was run
there: `el` is the main helper, and the map calls are mostly
`getLayer`/`addLayer`/`removeLayer`/`addSource`/`removeSource`/`getSource`,
then `on`/`off`, `flyTo`, `setPaintProperty`, `setFilter`.

## Proposal

Keep user code only in a sandbox, behind one RPC layer used in both directions:

- **SDK** (external embeds): a host page drives MapX inside an iframe.
- **Inverse SDK** (user code): MapX hosts the code in a `sandbox="allow-scripts"`
  iframe with an opaque origin and a strict CSP. The code sees no session,
  parent DOM or map, and drives MapX only through `mapx` v2. This guest API is
  allow-listed, typed and scoped to its view:
  - **Data:** view data, source rows through the API with its access checks, the legend.
  - **Map:**
    - Read: center, zoom, bounds, click and move events, rendered features of its own layers.
    - Write: fly or jump; sources and layers sent as JSON, prefixed and removed with the view.
  - **UI:** notify, theme, language, filters and transparency of its own view.
- **Libraries:** a vendored allow-list (ECharts, d3, d3-geo, topojson, a CSV parser), never loaded from a CDN.
- **Not in the sandbox:** custom WebGL layers are built-in view types (`vr`, `vz`).

The legacy `new Function` path is never ported.

**Migration:**
- The most common patterns become built-in widget kinds: time, chart and filter.
- An offline batch converts each script shape to the guest API. The result is stored as a new view version and the original is kept.
- Each converted script is run headless in the sandbox and marked `converted`, `needs_review` or `failed`.
- An unconverted widget shows "needs migration" and never runs the old code.
- Sending prod code to an LLM service needs the user's explicit OK.

**Go criteria:**
- **Isolation tests:** the guest can't reach the token, cookies, `parent.document`, or a fetch outside the CSP.
- **Speed:** RPC p95 under 5 ms.
- **Leaks:** no iframe or listener leak after 20 open/close cycles.
- **Conversion:** at least 80 % of dry-run scripts end up converted or flagged for review.
- **Visual check:** the three hand-checked widgets look the same as in legacy, in the 8 themes.

**No-go:** built-in widgets plus a declarative ECharts widget only; legacy
dashboards are listed for a manual rebuild.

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

The first prod run (the tables above) used `\.map\M` for map access, which
also counts `Array.map`. File 01 now counts `map.<method>(` calls only.
