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

Local anonymised dump (832 views, older than the extensions): 129 widget
scripts in 51 views, plus 17 `cc` views. The 129 scripts come down to **37
distinct shapes** once whitespace and comments are stripped, so conversion
works per shape.

| kind | type | scripts | views | loader | `modules.x` | helpers | map | DOM |
|---|---|---|---|---|---|---|---|---|
| widget | vt | 118 | 46 | 15 | 20 | 34 | 8 | 65 |
| widget | cc | 9 | 3 | 8 | 1 | 7 | 1 | 0 |
| widget | rt | 2 | 2 | 0 | 0 | 1 | 0 | 0 |
| cc methods | cc | 17 | 17 | 3 | 0 | 11 | 2 | 7 |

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

## Audit queries (read-only; `mx_views_latest`)

```sql
-- Code per kind and type, by dependency.
WITH code AS (
  SELECT v.id, v.type, v.project, 'widget' AS kind, w->>'script' AS src
  FROM mx_views_latest v,
       jsonb_array_elements(CASE WHEN jsonb_typeof(v.data#>'{dashboard,widgets}') = 'array'
                                 THEN v.data#>'{dashboard,widgets}' ELSE '[]' END) w
  WHERE coalesce(w->>'script', '') <> ''
  UNION ALL
  SELECT v.id, v.type, v.project, 'cc', v.data->>'methods'
  FROM mx_views_latest v
  WHERE v.type = 'cc' AND coalesce(v.data->>'methods', '') <> ''
)
SELECT kind, type, count(*) AS scripts, count(DISTINCT id) AS views,
       count(DISTINCT project) AS projects,
       count(*) FILTER (WHERE src ~ 'modulesLoad|moduleLoad')            AS loader,
       count(*) FILTER (WHERE src ~ 'modules\.\w+')                      AS modules_dot,
       count(*) FILTER (WHERE src ~ 'mx\.helpers|\mel\(')                AS helpers,
       count(*) FILTER (WHERE src ~ '\mmx\.')                            AS mx_global,
       count(*) FILTER (WHERE src ~ '\mmap\.|\.map\M|getMap')            AS maplibre,
       count(*) FILTER (WHERE src ~ '\mfetch\(|XMLHttpRequest|\$\.ajax') AS network,
       count(*) FILTER (WHERE src ~ 'document\.|window\.')               AS dom
FROM code GROUP BY 1, 2 ORDER BY 1, 2;

-- Modules declared in dashboards, and loaded from code.
SELECT 'declared' AS how, m AS module, count(DISTINCT v.id) AS views
FROM mx_views_latest v,
     jsonb_array_elements_text(CASE WHEN jsonb_typeof(v.data#>'{dashboard,modules}') = 'array'
                                    THEN v.data#>'{dashboard,modules}' ELSE '[]' END) m
GROUP BY 2
UNION ALL
SELECT 'loaded', x[1], count(*) FROM (
  SELECT regexp_matches(src, 'modules?Load\(\s*\[?\s*["''](\w[\w-]*)', 'g') AS x FROM (
    SELECT w->>'script' AS src FROM mx_views_latest v,
      jsonb_array_elements(CASE WHEN jsonb_typeof(v.data#>'{dashboard,widgets}') = 'array'
                                THEN v.data#>'{dashboard,widgets}' ELSE '[]' END) w
    UNION ALL SELECT data->>'methods' FROM mx_views_latest WHERE type = 'cc') s) t
GROUP BY 2 ORDER BY 1, 3 DESC;

-- Extensions, by views and projects.
SELECT x[1] AS extension, count(DISTINCT v.id) AS views, count(DISTINCT v.project) AS projects
FROM mx_views_latest v,
     jsonb_array_elements(CASE WHEN jsonb_typeof(v.data#>'{dashboard,widgets}') = 'array'
                               THEN v.data#>'{dashboard,widgets}' ELSE '[]' END) w,
     regexp_matches(w->>'script', 'moduleLoad\(\s*["'']extension["'']\s*,\s*["''](\w+)', 'g') x
GROUP BY 1 ORDER BY 2 DESC;

-- Distinct script shapes (whitespace and comments stripped).
WITH code AS (
  SELECT md5(regexp_replace(regexp_replace(w->>'script',
           '/\*[\s\S]*?\*/|//[^\n]*', '', 'g'), '\s+', '', 'g')) AS shape
  FROM mx_views_latest v,
       jsonb_array_elements(CASE WHEN jsonb_typeof(v.data#>'{dashboard,widgets}') = 'array'
                                 THEN v.data#>'{dashboard,widgets}' ELSE '[]' END) w
  WHERE coalesce(w->>'script', '') <> '')
SELECT count(*) AS scripts, count(DISTINCT shape) AS shapes,
       (SELECT count(*) FROM (SELECT shape FROM code GROUP BY shape HAVING count(*) >= 5) s)
         AS shapes_used_5_plus
FROM code;
```
