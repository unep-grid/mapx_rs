# Views panel

The left panel of the map shell ("Project's views") lists the views of the
project, in the project's order and nested groups ("List order"), with a search by title and a toggle that puts
a view on the map. The list comes from the API, for the current project and
the caller (see "API" below); vector views draw their tiles with their
style ("Vector layers"), the other types a placeholder until their item. Code: `web/src/views/` and
`crates/api/src/views.rs`.

| File               | Role                                                                 |
| ------------------ | -------------------------------------------------------------------- |
| `types.ts`         | `View`: a row of `views_current` as JSON (docs/schema.md); `ViewItem` |
| `decode.ts`        | Untrusted rows → `ViewItem` (never throws)                           |
| `fixture.ts`       | Hand-written views and the seeded generator; its own lazy chunk      |
| `source.ts`        | Where the list comes from: the API, or the fixture in dev (`?views=`) |
| `model.ts`         | i18n text, search, rows of the list state tree, keyboard navigation  |
| `list-state.ts`    | The list state (order, nested groups): decode, reconcile, moves, groups, sorts |
| `list-store.ts`    | The state shown: the project's or this browser's copy; undo, reset, groupless |
| `list-drag.ts`     | Drag and drop: where a dragged row lands, and the move               |
| `ListMenu.tsx`     | The list menu (right click) and the group dialog                     |
| `SaveListStateDialog.tsx` | Toolbox "Save views list state" (admins)                      |
| `store.ts`         | Active views (external store) and the `ViewsContext`                 |
| `map-layers.ts`    | Placeholder source and layers per active view                        |
| `ViewsProvider.tsx`| Loads the list of the current project, holds the store, keeps the map in step |
| `ViewsPanel.tsx`   | Search box, count, virtualised list of view cards                    |
| `../local-views/`  | Files dropped on the map: read, kept in this browser, listed ("Local views") |

## API

`GET /projects/{id}/views` answers `{views: [View, ...], state}` (`state`: the list state, "List order"): the current
version of every view shown in the project that the caller reads, as rows of
the "View shape" (docs/schema.md), without `data.attribute.table` (legacy
summary rows, left out as legacy MapX did). A project the caller may not see
answers 404 `not_found`; answers are never cached (`no-store`).

A view is shown in a project when it belongs to it (`project_id`), lists it
in the `data.projects` array, or is one of its external views
(`project_external_views`). The caller reads it, as in legacy MapX
(`getViewsByProject.sql`), when one of these holds:

| Rule | Who |
| --- | --- |
| `readers` holds `public` | anyone who may see the project, guests included |
| edited it (`editor_id`), or granted read or edit by id (`view_version_readers` / `_editors`) | that user |
| `readers` holds `members` / `publishers` / `admins` | that role in the project or higher |
| `editor_groups` holds `publishers` | publishers and admins |
| `editor_groups` holds `admins` | admins |

Root reads as an admin of every project (docs/auth.md, "Roles"). Only the
latest version of a view counts. The `includeAllPublic` option is not served yet.

Each row adds two fields computed for the caller:

- `editable` (legacy `_edit`): the caller is granted edit on the view by
  id, or is a publisher of the project (or admin, or root) and its editor,
  or `editor_groups` holds `publishers`, or holds `admins` and the caller is
  an admin;
- `metadataCheck`: for a public vector, raster or custom code view, the
  check of its source metadata (the source of `layerInfo` for a vector view,
  `source.metadataId` otherwise; a join source adds its base and joined
  sources, each checked, `mapx_view_source_metas`), `{valid, issues: [{test, reasons}]}`, the
  tests and limits of legacy `metadata/validation.js` and
  `settings/validation.json` (`crates/api/src/metadata_check.rs`): English
  title (1 to 300 characters), abstract and description of the styled
  attribute (1 to 5000), keywords and M49 keywords (at least one; one over
  30 characters is said but keeps the metadata valid, as legacy), contacts
  with valid emails, issuance (periodicity of 3 characters or more, release
  and modification dates: a date, or a date and a valid time), source URLs, licences with name and text.
  Lengths are counted in characters after trimming. A missing source fails
  every test; other views carry `null`. Lists only: tiles and extent, which
  read one view, skip it. The check needs no right on the source: legacy
  shows the source metadata of a public view to anyone who reads the view.

### Following the project and the caller

`ViewsProvider` loads the views of the current project (docs/projects.md):

- while the project store or the session is loading, the panel shows
  "Loading..."; no project: an empty list;
- another project: the list is loaded again and the map starts empty (no
  view stays on);
- a sign-in or sign-out (the project store reloads): the list is loaded
  again; views still listed stay on, the others leave the map. A list
  belongs to a caller and a project and is never shown to another, not even
  while the next one loads;
- an answer for a project left meanwhile is aborted and ignored;
- a failed load: an empty list and "Views could not be loaded".

## Tiles

`GET /projects/{project}/views/{view}/tiles/{z}/{x}/{y}` (an extension such
as `.mvt` after `y` is accepted) answers the Mapbox vector tile of a vector
view (`vt`), built by PostGIS with the SQL function `mapx_view_tile`
(migrations `20261127000008`, `…09`): the features of `layers.<source id>`
(`data.source.layerInfo.name`) in the tile, reprojected to Web Mercator
(`ST_AsMVTGeom`, extent 4096, buffer 64), with only the attributes the view
uses (`data.attribute.name` and `data.attribute.names`, as legacy; numbers
and booleans as they are, other types as text) and `gid` as the feature id.
The tile layer is named after the view, as legacy. The search envelope
carries the encoder buffer (features across an edge are kept), is brought
to the SRID of the table (its index is used; SRID 0 is read as WGS 84),
and lines and polygons are simplified to the tile resolution. `gid` is the
feature id when it is an integer column. A legacy mask source
(`layerInfo.maskName`) keeps the points inside it and clips lines and
polygons to it. A tile holds at most 50 000 features, takes at most 15 s
(`statement_timeout` of its transaction), and at most four are built at
once, so tiles never take the whole connection pool.

| Answer | When |
|---|---|
| 200 `application/vnd.mapbox-vector-tile` | features in the tile |
| 204 | none |
| 400 | z above 22, x or y outside the zoom level |
| 404 | the caller does not read the view in the project (rules of "API"), not a vector view, no source or no vector table |

Answers are personal and never cached (`Cache-Control: no-store`): a
cached tile would outlive a sign-out. The app
server compresses them with gzip, as the view lists (a world tile of a
dense layer: 160 kB to 90 kB; the World view list: 488 kB to 124 kB).
Identifiers reach SQL only as bound parameters; the function quotes them
(`%I`) and refuses anything but a source id; dynamic SQL inside a database
function is the one way to read a table named by data, the API itself
builds no SQL. Unlike legacy, there is no tile cache (Redis).

## Vector layers

An active vector view of a project draws its tiles ("Tiles") with its
legacy style (`web/src/map/vector-style.ts`, rebuilt from the behaviour of
legacy `style_vt/`): `decodeVector` reads `data.source`, `data.attribute`
(`type: number` gives numeric classes, else categories),
`data.geometry.type` and `data.style`; `vectorLayers` gives the MapLibre
layers, bottom to top, under the basemap labels (`mxlayers` anchor), and
`vectorLegend` the legend.

| Style | Layers |
|---|---|
| custom (`style.custom.json`, enabled) | the given layer, on the view tiles; no legend |
| no attribute or no rule | one layer for every feature, in the view colour |
| a rule `all` | one layer for the features with a value |
| rules | one layer per rule; numeric classes from each value up to `value_to` or the next value (`includeUpperBoundInInterval` moves the bound, the first class includes its lower bound, the last its upper one, an open last class has no upper bound; with upper bounds included, a class ending where the previous one ended is dropped, as legacy); categories compared as stored (text, number and boolean are distinct classes); the first rule on top unless `reverseLayer` |
| nulls | at the bottom, unless `hideNulls`: without a null value, the features missing the attribute; with one (a sentinel such as `0` or `-9999`), the features holding it |

Per geometry: points are circles (radius half the size, default 10), or
icons with a sprite (`icon-size` = size / icon width); lines are lines
(width = size, default 2); polygons are fills with an outline
(`polygonBorderConfig`: none, its colour, or an automatic darker or
lighter shade) and a pattern layer above with a sprite. Sprite names are
looked up in the MapX sprites (default, then `patterns:`); a name the map
does not have is drawn without it; the atlases may load after the view,
so such a view is drawn once more when the map is next idle. Icon sizes
use the display width of the image (a @2x atlas counts half). `gid`, the
feature id of the tiles when it is an integer, is read from the id. A
custom layer MapLibre refuses (imported paint or filter) gives way to the
rules. While the project store reports an error, the list on screen keeps
the tiles of its project. `zoomConfig` limits the zooms and, with
size factors, scales sizes with the zoom. Colours carry the rule opacity.

The legend shows under an active vector view in the list: one row per
class (swatch by geometry, label in the interface language, else the
value), the null class when it has a label; every class, the row grows
with it. It is not focusable: the row names it as its description
(`aria-describedby`). Views without a project (fixture) and the other
types still draw placeholders.

Not yet: label symbols (`showSymbolLabel`), the legacy source summary
(numeric bounds from the data), legend filters (item "Filters").

## Raster views

A raster view (`rt`) draws its own tile URLs (`data.source.tiles`: XYZ,
TMS or WMS with `{bbox-epsg-3857}`) as a MapLibre raster source with the
source options legacy passed on (`tileSize`, 512 when absent as in
MapLibre; `scheme`; `bounds`; `minzoom` and `maxzoom`), under the basemap
labels (`web/src/map/raster.ts`). On an https page only https URLs are
kept (http ones would be blocked), http(s) otherwise. When on, its row
shows the legend image (`data.source.legend`, in a 120 px box, under one
line of `legendTitles` in the interface language) as the row description;
an image that does not load is dropped; a click on a legend does not
toggle the view. The full-size legend comes with the view tools. The tiles come from the view's own servers:
they need CORS, as MapLibre fetches them. Legacy routed some sources
through a mirror proxy (`useMirror`, 14 views of the dump): not served yet
(PLAN, open question), so those views draw nothing and say so; reaching the
upstream host directly would expose the viewer to it.

Story map (`sm`) and custom code (`cc`) views are listed with their type;
turning one on says that they open in a later version (M6) and draws
nothing. In a project no view draws a placeholder any more; the dev fixture
(no project) still does.

## Zartigl views

A 4D cube view (`vz`, "Cube 4D" in French) draws a layer of the built-in
zartigl catalog (`@fxi/zartigl/catalog`: Zarr fields, GeoVideo archives,
WMTS) as a custom WebGL layer under the next view. Its settings are
`data.zartigl`, the options of the legacy ArcoMapLegend without its
elements, checked by the API (`view_edit/zartigl.rs`):

| Key | Meaning |
|---|---|
| `layer` | Catalog id or alias (required to draw). |
| `source` | `auto`, or one source type the layer offers (`geovideo`, `zarr`, `wmts`). |
| `timeRange` | `{trailing: "P1M"}` (the last month, …) or `{start, end}`; absent: all dates. |
| `time`, `depth` | The step shown first; absent: the latest date, the surface. |
| `geoVideo` | `autoplay`, `loop`, `stepsPerSecond` (0–120]. |
| `style` | Override of the layer's own style: `palette`, `reversePalette`, `renderMode` (`particles`, `raster`, `raster+particles`), `raster`, `particles`. Only the keys changed are stored. |

**Engine.** One handle per view drawn (`web/src/zartigl/runtime.ts`) holds
the engine, loaded on first use, and a snapshot of what the widgets show
(status, time and depth axes, playback, legend), new at each engine event.
The renderer (`view-types/vz.ts`) opens it with the view and closes it when
the view goes. A new style (a save, or the style window's preview) goes to
the engine drawn; any other change opens a new engine. A hidden page
suspends every engine and resumes them when shown. A theme change does not
touch the map style, so the layer stays.

**Widget** (built in, `web/src/dashboard/zartigl/CubeWidget.tsx`): one
card per view, of a fixed height (several cube views never mix their
controls).
- **Header:** the title and the date shown; the date opens a calendar of
  the dates with data (UTC, times listed for a day with several steps).
- **Chart:** the card itself. Over time (dates across at their true dates,
  gaps show) or by depth (levels down from the surface, evenly spaced); a
  press or drag anywhere chooses the step, the keys too. A point picked on
  the map (Enter takes the centre, Escape stops) draws its values, drawn
  with d3, read again when the other axis moves. Over time, the depth
  levels run down a rail at the end (ticks, the ends and the level named;
  locked while a GeoVideo plays).
- **Bar:** previous / play / next; loop and pick; the axis (time or depth,
  when the layer has levels); a menu with the speed, the point picked
  (closed from there) and, for its editors, the style window. Stepping
  works on every source; **playing only from a GeoVideo source**: playing
  a data source would read every step of the period (terabytes left
  running), so play and loop are disabled there and the menu says why.

**Editing.** The view editor has a Layer section: the catalog layer
(searched as one types), its source, the dates shown, autoplay and loop.
Another layer resets the source, the style and the steps. The style
window (card action, or the widget menu) edits the palette, the drawing
of a flow (particles, field, both), the field (opacity, log scale, a fixed
colour range) and the particles (density, speed, trails, glow); the map
shows each edit at once, and "Layer defaults" clears the override. It reads
the style drawn, so it asks to show the view first.

**Limits.** The engine decodes Zarr chunks on the main thread; moving it to
workers is a change of `@fxi/zartigl` (after TODO 7). Time is per view:
views are not synchronised yet. The catalog explorer (switch layer
temporarily, create a view from it) is TODO 7a.

## View card

A view in the list is a card (`web/src/views/ViewCard.tsx`; boards 03, 04;
legacy view item, user steer 2026-11-27): everything about the view is in
the card, in legacy order, with no menu and no floating panel.

- Header: ring toggle and title (one button, `aria-pressed`, named by the
  title and type, described by the badges), then the badges. The header
  keeps its height open or closed: opening only adds below it.
- On the map, below the header: the legend (vector: a class click filters
  the map, see "Filters"; raster: the image, full size in a dialog on a
  click), the description (`data.abstract`, scrolls when long), the action
  bar, and the settings section its settings button shows.

The list (`ViewsPanel.tsx`) is a list of cards, virtualised; rows are
measured, so a card opening moves nothing above it. Keyboard: the group
buttons and view toggles are one roving tab stop (arrows, Home, End; Left
and Right fold groups); Tab from a toggle enters its open card, whose keys
are its controls' own. (An ARIA tree cannot hold the controls of an open
card: axe `aria-required-children`.)

Action bar, as legacy `view_controls.js` per type and right (`view-actions.ts`);
later ones stay focusable, `aria-disabled`, described "Not available yet".
The metadata issue badge is a button (dialog of the failed tests).

| Action | Shown for | Now |
|---|---|---|
| Zoom to all features | vector with an attribute and a declared geometry, WMS raster | fits the map to the view: its stored extent (`data.geometry.extent`), else the bounds of its raster source, else `GET /projects/{p}/views/{v}/extent`; padding 40 px, zoom 16 at most; no extent: said |
| Zoom on displayed features | vector with an attribute and a declared geometry | later |
| Reset the view | all but story maps | clears its filters and transparency |
| Settings | vector, raster | shows the settings section ("Filters") |
| Download, code template, attribute table | vector with an attribute (download: raster, custom code too) | later (M4, M5) |
| Edit | editors of the view, in its own project | opens the view's editor window ("Editing a view") |
| Edit code | custom code views, developers | opens the code window ("Editing a view") |
| Remove | editors of the view, in its own project | asks, then deletes ("Creating and deleting views") |
| Dashboard, style | editors of the view, in its own project (style: declared geometry) | later (M5) |
| Share in another project | signed in | later |
| Open original project | shared views | later |
| Read / edit story map | story maps | later (M6) |

`GET /projects/{project}/views/{view}/extent` answers `{extent: [west,
south, east, north]}` for a view the caller reads, or 404 `no_extent`.

The API takes, in order: the stored extent; the bounding box of the
source metadata (`spatial.bbox`: the layer source of a vector view, the
`metadataId` source of a raster view), skipped for a masked view; for a
vector view, the extent of its features (`mapx_source_extent`): each
geometry brought to WGS 84 before the box is taken, so projected sources
keep their extremes; with a mask, only the parts inside the mask, so the
extent tells nothing of what the mask hides. That scan shares the limits
of tile builds: four at a time, 15 s at most.

## Editing a view

"Edit this view" (editors of the view, in its own project; not for local
or temporary views) opens the view's editor in its own window
(`ViewEditor.tsx`, `edit.ts`; legacy "Edit view" panel, `view_edit.R`
"edit config"; board 08: one column of labelled fields, footer Close /
Save). Several editors can be open at once, one per view, with the other
windows (docs/design.md, "Windows"); the same view again brings its window
to the front. Saved, the list reads the project's views again and the
window stays open on the new version ("Saved at 14:02", as legacy); the
note goes to the notification panel without opening it.

The editor reads `GET /projects/{p}/views/{v}/edit` (401, 404 as for the
view, 403 when the caller does not edit it, or reads it in another project
than its own: a view is edited in its own project only, as legacy):
`{view, editors, projects}`: the stored view with only the `data` keys
the sections read (a story or a style stays on the server), the users
granted edit as `{id, email}` (`email` null unless the caller publishes in
the view's project: a member made editor sees ids), and the projects it
lists as `{id, title}` (no title for one the caller does not see).

Sources are found by the source search (D-24), the one list behind every
source picker: `GET /projects/{id}/sources/search` (module `source_search`:
`accept`, `accept_geometry` (the scope of the picker, which bounds the list
and the facets), `q`, `type`, `geometry`, `editor`, `tag`, `from` / `to`, `rows_min` /
`rows_max`, `capability=read|edit`, `exclude`, `sort`, `desc`, `lang`,
`offset`, `limit`) gives `{items, total, next, facets}`; an item holds its
type, declared geometry, editor, modification date, estimated rows, fields,
file size, the views using it, its tags and whether the caller edits it.
Reading is for publishers; `capability=edit` lists the tables a member
edits. `SourcePicker` (`web/src/sources/SourcePicker.tsx`) is its only
caller: a field of a form, or a window alone for a tool; the caller fixes
the scope (`accept`, `geometry`, `capability`, `exclude`).

The row in hand is located by `GET /projects/{id}/sources/{source}/preview`
(module `source_preview`), for who reads or edits the source (404
otherwise): `{type, extent, cols, rows, cells, sampled}`. A layer: counts
of its features on a grid of 16 cells on the longer side of its box
(`cells`: `[col, row, count]`, row 0 the north), in WGS 84 whatever the
reference system of the layer, read on at most 20 000 rows (a sample of
the pages of a larger layer); a hosted file: the box of its header; a table or an external
source: `extent` null. The picker draws it as a `CoverageThumbnail`, asked
once a row is held 200 ms.

Other choices are searched as one types (`ChipPicker`; there are hundreds
of projects and thousands of users), 20 at most, case-insensitive:

- `GET .../edit/projects?q=`: active projects where the caller publishes
  (root: any), the view's own left out, by id or a title in any language;
- `GET .../edit/members?q=&role=&offset=`: members of the view's project
  by address, for its publishers and admins (403 otherwise): `{members:
  [{id, email, role}], total, next, roles}`, 20 a page, `roles` counting
  what the text matches. Its only caller is `UserPicker`
  (`web/src/users/UserPicker.tsx`), a resolver of the search browser
  (D-24); the groups of roles stay a field of their own;
- `GET ./edit/sources/{source}`: `{id, geometry: {kind,
  count, kinds}, attributes: [{name, type}]}` of a vector source the caller may pick (the layer or
  mask in use too only while the caller may pick it: its columns are not
  shown otherwise); `mapx_source_geometry`: point, line or polygon, the
  most frequent first, empty geometries left out; attributes without
  `gid`, geometry and `_mx…` columns. Join sources come when tiles draw
  them; globally shared sources are not offered (as the legacy view
  picker).

| Field | Picker | Checks (form and API) |
|---|---|---|
| Title, abstract | by language (English and the interface language shown, others folded; legacy tags kept) | English title required, 1–300 characters; abstracts up to 5000 (legacy `validation.json`, counted in characters); no English abstract required, so legacy views save back |
| Other projects where the view is visible | projects, searched | a new project needs the caller to publish there |
| Read access groups | myself, public, members, publishers, admins | |
| Edit access groups | groups (myself, publishers, admins) | |
| Members with edit access | members of the view's project, searched in their own window by publishers (`UserPicker`: by role, by pages); others see and remove the chosen ones | a new member is a member of the view's project |
| Source layer (vector) | sources, searched, one; its geometry as read ("Polygon (n = 1,234)"), a choice when the layer holds several kinds | the layer and mask are ones the caller may pick now, checked at every save that sends them; the kind asked, else the stored one, else the most frequent; a layer in use cannot be cleared |
| Source attribute, secondary attributes | the layer's attributes | columns of the layer; the type is read from it |
| Add a mask, source layer mask | sources, searched, one | another readable layer with a geometry |
| Raster tile links (raster) | tiles endpoint (WMS GetMap with `{bbox-epsg-3857}`, or a `{z}/{x}/{y}` template), legend image, tile size (256, 512), mirror flag, legend titles by language; "Test" loads the zoom 0 tile and the legend as images in the browser, only when asked (the server never fetches these URLs) | http(s) URLs without user or password, at most 4000 characters |
| WMS configurator (raster) | a service address (https), its layers (named, titled, with a box, as legacy), one picked: "Generate URLs" fills the tiles (GetMap 1.1.1, EPSG:3857, `{bbox-epsg-3857}`, the tile size) and the legend (GetLegendGraphic) | the browser reads GetCapabilities, as legacy: https, the service must allow CORS; fetched and parsed in a worker (`wms-fetch.ts`, `wms-parse.ts`, streaming `saxes`), at most 20 MB and 20 s, without credentials or referrer; the API never fetches these URLs (no request forgery to guard); http services wait for the mirror |
| Metadata source (raster) | external sources, searched, one | a new link: publishers, to an external source of the view's project they may pick now (global ones are not offered, as the legacy view picker); a link kept as it is needs no check; an established link is replaced, never removed; not required for a view without one, so legacy views save back (the metadata badge says it is missing) |

A custom code view has its code window ("Edit code", developers only:
`MAPX_DEVELOPER_IDS`, legacy developer role; legacy "Edit custom code"):
a large CodeMirror editor (MIT; legacy Monaco) for `data.methods` and its
external metadata source, saved alone (`code`), with the version check and
"Saved at" of the editor window. The code runs on the map in a later
version (M6): no preview yet. The form answer carries the code (`methods`)
and `writeCode`; others see it read-only.

`PUT /projects/{p}/views/{v}` takes `{versionId, title, abstract,
projects, readers, editorGroups, editors, source?, raster?, code?}`;  the
general fields come together (any of them asks for all, `title_required`
else), absent: kept as stored, readers and editors by id included, as
legacy saved the code alone (a section window saves its part alone; a
save with no part is `nothing_to_save`); (`source`: `{layer,
attribute, attributes, mask, geometry}`, vector views only; `raster`:
`{tiles, legend, tileSize, useMirror, legendTitles, metadataId}`, raster
views only; absent: unchanged) and answers `{versionId}`, the
version it wrote. It writes a new `view_versions` row in one transaction,
the `views` row locked: another version saved since `versionId` gives 409
`stale` (legacy only warned); the form says so and reads the view again on
request. The new version keeps every other key of `data` as stored, title
and abstract entries that are not texts, the type and project, and the
readers granted by id; editors already granted stay (a new one must be a
member of the project); the caller becomes its editor and is among its
editors by id (as legacy). A source sets `source.layerInfo` (`name`,
`maskName`), `attribute` (`name`, its type read from the layer, `names`:
the attribute then the secondary ones) and `geometry.type`, keeping the
other keys; another layer drops the stored extent and credits
(`source.attribution`; not rebuilt: the app reads credits from the
source metadata), another layer or attribute resets the style and
the value summary (`attribute.table`), as legacy; lines get
`style.spriteEnable: false`. Roles are read before the write, as on every
route. Errors: 400 `bad_version`, `title_required`, `too_long`,
`bad_language`, `bad_text`, `bad_groups`, `bad_projects`, `bad_editors`,
`bad_source`, `bad_attribute`, `bad_geometry`, `no_geometry`, `too_many`.
A raster source sets `source.tiles` (the template twice, as legacy),
`legend`, `tileSize`, `useMirror`, `legendTitles` and `metadataId`, keeping
the other keys; a metadata source drops the inline `source.meta` (legacy).
Errors there: `bad_tiles`, `bad_legend`, `bad_tile_size`, `bad_mirror`,
`bad_metadata`, `bad_raster`, and for `code` (`{methods, metadataId}`,
custom code views, developers, at most 500 000 characters) `bad_code`. Choosing sources (layer, mask, metadata) is for publishers, as the legacy
source picker: a member granted edit on a view sees them read-only
(`pickSources` in the form answer) and the source searches answer 403.
URLs are parsed as browsers do (WHATWG; backslashes refused). An untouched
template keeps the stored tile list. The form sends `source` and `raster` only when they changed: a rename leaves the layer
alone even when its access or columns changed since.

## Creating and deleting views

"Create a new view" (Toolbox, Views; publishers of the project; legacy
`tools_view_new.R`) asks a type (vector, external raster, 4D cube, story map; custom code
for developers) and a title in the interface language, then opens the new
view's editor window. `POST /projects/{p}/views` `{type, title: {lang:
text}}` answers 201 `{id}`: a draft read and edited by its creator
(`self`) until its read groups are set; a raster or custom code view comes
with its external metadata source, titled as the view (legacy). Errors:
`bad_type`, `title_required`, `bad_language`, `too_long`; 403 for custom
code without the developer role.

"Remove this view" (action bar, editors of the view in its own project)
asks first, in a dialog that says what goes (the view and its versions,
for good; its listings in other projects; story maps lose it; its own
external metadata source; data sources stay). `DELETE /projects/{p}/views/{v}` answers
`{id, sourceDeleted}`: the view and all its versions go (shared and
external listings with them); its external metadata source of the project
goes too when no other view uses it (legacy). Its windows close, and the
list reads the project again.

The round trip (`crates/api/tests/view_roundtrip.rs`, run with the importer
fixture): every view of the light dump, its General part sent back
unchanged, saves back JSON-equal (825 of 832; the client sends nothing for an untouched view, `changedGeneral`); the 7 without an English
title are refused, as legacy, and only those.

## Filters

The legend of an open vector card filters by class; the settings section
(`web/src/views/ViewSettings.tsx`, shown by the settings button of the
action bar, inside the card) holds the other filters and transparency, as
legacy (`elViewListFilters`):

| Tool | Shown for | Filter added to every layer of the view |
| --- | --- | --- |
| Legend (the card legend) | a vector view with a legend | the classes pressed (none: all); the others are dimmed |
| Filter by values | `attribute.type` `string`, `array`, `character varying`, `boolean` | the values checked, compared as text (as tiles carry them: an array as `{a,b}`) |
| Filter by numeric value | `attribute.type` `number`, `double precision`, `integer`, `bigint` | the range; features whose value is not a number, and the null class, stay |
| Filter date | `attribute.names` holds `mx_t0` | with `mx_t1`: periods overlapping the range; else starts within it; text times stay |
| Transparency | every view | the layer opacities scaled |

Switched off, a view closes its card and settings. Changes reach the map once a frame. Transparency scales a numeric
opacity and keeps one that is an expression (a custom style). "Reset the
view" clears them; a view switched off forgets them
(`filter-store.ts`). Expressions: `filters.ts`; applied by `ViewLayers`
(`map-layers.ts`) on top of each layer's own filter.

Values and ranges come from `GET /projects/{p}/views/{v}/summary`
(`mapx_view_summary`, legacy `getSourceSummary`): `{attribute, time}`,
where `attribute` is `{name, kind: "number", min, max}` or `{name, kind:
"text", values: [{value, count}], truncated}` (most frequent first, 1000 at
most; blanks, nulls and the null value of the view left out; a null value of
`undefined`, `null`, `na` or empty means none, as legacy), and `time` is
`{min, max, t0, t1}` from `mx_t0` / `mx_t1`. In a masked view, only
the features touching the mask count. A whole-table scan, bounded as tile
builds are (four at a time, 15 s). Not cached yet (legacy kept summaries in
Redis): TODO follow-up.

## Attribute table

The "Attribute table" action of a vector view with an attribute opens its
table (`web/src/views/AttributeTable.tsx`, legacy
`viewToTableAttributeModal`), in a floating window (move, resize, maximize;
`components/floating-window.tsx`): the map and the card stay usable; a
window per view, several at once, the same view again brings its table to
the front (docs/design.md, "Windows"; legacy showed one at a time). Tabulator (D-8, MIT) scrolls through the rows, loading
blocks of 100 from the API as the scroll nears the end, sorted by the API;
row numbers first and long text wrapped, as legacy; `gid` is hidden. The table follows the filters of the view
(a change reloads it from the first page), as the map filters: legend
classes (categories as values, compared as text; numeric classes as ranges
with the bounds the map uses; the null class, or its null value; a class
matching nothing matches no row), values, the numeric range (rows without
a value stay, as the null class on the map) and the time range (only when
the view shows `mx_t0`, with `mx_t1` when it shows it; text times stay).
Cells and titles are plain text (Tabulator `plaintext` formatter): source
values are never markup. Column titles are the attribute
names; aliases from the source metadata come with "Metadata and source
summary". Export CSV shows, unavailable until downloads (M5). ARIA:
Tabulator makes its root the grid around a focusable scroll box; the scroll
box becomes the grid (owning the header row). A filter change builds a new
grid (an answer of the old filters never lands in it); an answer of an
earlier sort is dropped; the grid is built a tick after mount (a StrictMode
remount builds nothing) and, torn down during its own build, destroyed
once built.

`GET /projects/{p}/views/{v}/table` (`crates/api/src/view_table.rs`,
`mapx_view_table`): `offset`, `limit` (at most 500), `sort`, `desc=1`,
`count=0` (no total: the client keeps the total of its filters, so later
pages do not count again), and the filters `v`, `lx=1` (legend on), `lv`,
`lr=from,to[,1|0,1|0]` (bound inclusivity), `ln=1`, `la=1`, `min`/`max`,
`tfrom`/`tto`. It answers `{columns: [{name, type}], rows, total}`: the
view's columns (`attribute.names`, the attribute, `gid`) that the source
has, never a spatial column (geometry, geography; nor in tiles), in the
mask of the view; values are bound, never spliced. A page scans
the source, bounded as tile builds are (four at a time, 15 s).

## Metadata

The metadata badge of a view card (a button) opens its metadata
(`web/src/views/ViewMetadata.tsx`, legacy `viewToMetaModal`) in a floating
window: the view (title, id, type, description, first and last dates, its
project, the other projects it is shown in, reader and editor groups, the
metadata link of a raster), the summary of its source and of each joined
source (title, id, description, notes, attribution, citation, keywords,
geographic, GEMET and topic keywords, languages, contacts, licences,
homepage, download and annex links, periodicity, dates, temporal range),
the description of its attributes, and, for a vector view, the values of
its styled attribute (the source summary: most frequent values and their
counts, or the range, and the time range).

Metadata is free JSON written by editors: decoded as untrusted
(`metadata.ts`), links kept only when http(s), opened in a new tab without
referrer; legacy HTML in texts is shown as plain text (`lib/html-text.ts`,
an inert parser: no script, nothing loaded), as are view descriptions in the
card.

`GET /projects/{p}/views/{v}/metadata` (`crates/api/src/view_meta.rs`)
answers `{view, sources: [{id, meta, prefix, part}]}`, for a view the caller reads.
The metadata source (`metadataId`) is read for raster and custom code views
only, and only when external (metadata-only), as legacy: a view cannot
point at a data source to show it. Join parts carry their column prefix:
their attributes show as the joined layer names them. `data.projects` may
be one id or a list. Contact e-mails are kept when one plain mailbox
(nothing a `mailto:` would read as more recipients or headers).
Projects are named only when the caller may see them. Legacy also listed
the editors of a view and their e-mails: not served (personal data).

## Local views

Files dropped on the map, as legacy (`mx_helper_map_dragdrop.js`, view type
`gj`): GeoJSON (`.geojson`, `.json`), KML, GPX and zipped shapefiles.
Larger or other formats go through the source uploader (docs/uploads.md).
Code: `web/src/local-views/`.

- **Where:** a drop on the map (a card says what it reads while files are
  over it; a file let go elsewhere never opens in the tab), or Toolbox →
  Views → "Add files to the map" (a file picker: the keyboard and
  single-pointer way). A project must be open.
- **Read in the browser:** GeoJSON and shapefiles in a worker
  (`parse.worker.ts`, two minutes at most per file), KML and GPX on the page
  (DOM parser, `@tmcw/togeojson`). Limits: 200 MB (legacy
  `upload_size_max`), 20 MB for KML and GPX (read on the page). A zip is read
  by `zip.ts`: its central directory (1000 members at most), then only the
  first `.shp` with its `.dbf`, `.prj` (required, read by proj4; the
  shapefile is reprojected from it, `shpjs`) and `.cpg`, inflated from 16 KiB
  input chunks within 400 MB, each checked against its length and CRC-32: a
  zip bomb or a damaged archive stops there.
- **Checked:** points, lines (two positions or more) and polygons (closed
  rings of four positions or more), finite coordinates within longitude and
  latitude; one family per file (as legacy); features without geometry or
  with collections left out. Properties are made safe to draw and keep:
  objects and arrays become their JSON text, keys named like built-in
  object members (`hasOwnProperty`, `__proto__`…) or starting with `$`
  (MapLibre's own) get a leading underscore.
  Refusals say why, per file; a batch gives one message for the added files
  and one for the refused ones.
- **A view per file:** `MX-GJ-` and ten characters, titled by the file name,
  listed first in the browser's list state (can be moved and reordered, even in
  an empty project, and stripped when saving the project's views state to the
  server; when the project's list fails, they alone stay listed), switched on,
  the map fitted to it. Drawn in its
  view colour (a circle, line, or fill and outline layer), read by the
  feature popup; badge "local"; actions zoom, reset (opacity), "Upload to
  the project" (docs/uploads.md, the stored file sent as is) and "Remove
  from this browser" (said once the browser has let it go; focus moves to
  the next row).
- **Kept in this browser** (IndexedDB `mapx-local-views`, by project), not
  on the server; only with the list of the current caller and project. A
  browser that cannot keep them (no IndexedDB, private mode, quota) shows
  them for the session, also after a project switch, and says so.
- **Never on the main thread** (a large file must not freeze the page, the
  reason MapX left R): the parse worker hands back a summary and the
  features as GeoJSON text in a Blob (`pack`), never the objects. The store
  has two parts (version 2): `views`, light records (title, extent,
  geometry, attributes, count) read with the project, and `data`, each
  view's Blob, read only when it is drawn or sent; both written and removed
  together. A version 1 store (features in the record) is upgraded once in
  a worker (`upgrade.worker.ts`); an open blocked by another tab gives up
  after 5 s (views for the session). On the map, a view is a vector source
  `mxlocal://<id>/{z}/{x}/{y}` (`tiles.ts`): a worker (`tiles.worker.ts`)
  reads the Blob, indexes it with geojson-vt and encodes each tile as PBF
  (`/vt-pbf`), handed to MapLibre without a copy; the index is
  dropped when the view leaves the map. A GeoJSON source would not do:
  MapLibre 6.18 fetches a `blob:` URL on the main thread and sends the
  parsed features back to it. `e2e/local-views.perf.spec.ts` keeps it so:
  60 MB of points, no long task over 300 ms while the project loads, 700 ms
  while drawing (MapLibre taking dense tiles from its worker, about 350 ms).

## Badges

A view row shows its badges in legacy order (`web/src/views/badges.ts`,
board 03 "View badges"): public (`readers` holds `public`); metadata issue
(public, and `metadataCheck.valid` is false); shared (its project is not
the open one) or else a lock, open when `editable`, closed otherwise; and
metadata and statistics. The row is named by its title and described by
its badges (their labels, legacy `view_badge_*`), then its legend and the
tools hint. A click on the issue badge, or "Metadata validation" in the
tools menu, lists the failed tests and their reasons in a dialog; closing
it returns focus to the row. The metadata and statistics badges open their
panels when those are built (M4 "Metadata and source summary").

## Types and the schema

`View` mirrors one row of `views_current` as JSON: column names in camelCase
(`project_id` → `projectId`), with two renames, `view_id` → `id` (the stable
id) and `id` → `versionId` (the version, legacy `pid`); `modified_at` is an
ISO 8601 string; bigint columns (`versionId`, `editorId`) are decimal
strings, since ids may exceed `Number.MAX_SAFE_INTEGER`. The `data` document
keeps its stored keys (`title`, `abstract`, `classes`, `collections`,
`projects`, `style`, `geometry`, `source`, `_legacy`), all typed `unknown`:
the importer guarantees a key's shape only when the key exists (the
document may be `{}`) and does not check `title`, `geometry` or `source`.
The API serves this shape ("API" above).

### Decoding

`ViewsProvider` decodes whatever the source returns (`decodeViews`) into
`ViewItem`s before anything indexes or draws them:

| Input                                   | Result                                              |
| --------------------------------------- | --------------------------------------------------- |
| not an array                            | empty list                                          |
| row not an object, id not a non-blank string, unknown type | row dropped                      |
| repeated id                             | first row kept                                      |
| `data` not an object                    | treated as `{}`                                     |
| `title` not an object; entries not a non-blank string under a language tag | entries dropped; no text left: the panel shows the view id |
| `collections` not an array; non-string or blank entries | dropped; none left: "Other views" |
| `geometry.extent` missing, not four finite numbers in range, or reversed | `extent: null`: no placeholder on the map |
| `versionId` not a decimal string or safe integer | `""`                                          |
| `readers` not an array, or without `public` | `isPublic: false` (Rights: restricted)          |

`decode.test.ts` runs the documents the importer produces (the
`view_data` cases of `crates/importer/src/normalise.rs`, including `{}` and a
document kept under `_legacy[""]`) and the unchecked shapes through it.

i18n titles are text by language tag. `resolveText` follows the interface
rule (language, then English), then the other interface languages, then any
other tag with a text (sorted), since a title may exist in one language only
(`{ "it": "Lago" }`); the text keeps its tag (`lang`, `dir="auto"` on the
title), so an Arabic-only title reads right to left inside an English list.

`types.test.ts` reads the two tables of the "View shape" section of
docs/schema.md and compares them with `Required<View>` and `Required<ViewData>`
samples: tsc rejects a sample that misses or adds a field, the test rejects a
sample that differs from the documented columns and keys, and checks that
bigint columns are documented as decimal strings and which keys are
unchecked.

**Groups.** Groups come from the project's list state ("List order"), not
from the view data. A list without a state shows its views flat.

## Fixture

- `HAND_WRITTEN`: 21 made-up JSON rows in five collections plus two without
  one, the four view types, titles in one to four languages (including
  Arabic-only, French-only and Italian-only titles), each with a legacy extent.
- `generateViews(n, seed = 1)`: `n` views from word lists (some with a French
  title), twelve collections and some without one, random extents;
  deterministic per seed (mulberry32).
- `categoryState(views)`: a list state for those views, as a project would
  keep one: a group per first collection (by name), views without one in a
  last "Other views" group, views by title. The dev fixture is served with it.
- Dev and e2e servers only: `/?views=fixture` loads the hand-written set and
  `/?views=1000` 1000 generated views (`viewsFixture`, up to 10 000), in
  place of the API. `import.meta.env.DEV` is false in a build,
  so the parameter does nothing there.

The fixture is its own chunk, loaded with a dynamic import.

## Panel

- **Search**: labelled search box ("Search views by title"); matches every
  word of the query against the title shown (current language with
  fallback), ignoring case and the combining diacritics of Latin, Greek and
  Cyrillic (`foldText`: U+0300–U+036F after NFD; marks of other scripts, such
  as Bengali vowel signs, are letters and stay). A polite live region
  announces "Views shown: n of total". No match shows "No views found".
- **Groups**: header with the colour dot, the name and the number of views
  shown (nested groups included), folded and unfolded by click or keyboard;
  nested groups indent their content (12 px a level). While a query is active every group with a
  match starts open; folding during a search is kept for that search only,
  and clearing the query restores the folding chosen before it.
- **Rows**: a view item card (board 04, `components/view-item.tsx`): ring in
  the view type colour, thicker when the view is on, and the title (two lines
  at most); the type is read to screen readers. The row itself is the control.
  A clipped title shows in full in a Tooltip when its row has focus or the
  pointer (only when clipped, so screen readers do not hear it twice).
- **Filter bar** (`ViewsFilterBar.tsx`, one row): the rounded search field
  with its icon; the "Filter activated views" toggle (eye icon, filled when
  pressed: only the views on the map); the **Filters** button showing
  "shown / total", with the accent border and a dot (and "Filters on" for
  screen readers) when facets are picked. It opens a popover (dialog
  "Filters") of facets with counts (`facets.ts`):
  - **View type**: every type of the registry;
  - **Features**: dashboard (widgets of its type or stored), time slider (`mx_t0` with a
    styled attribute), custom style; a view may have several or none, and
    passes with any one picked;
  - **Rights**, one pair per row: this project / other projects (a view
    without a project belongs to the map in use), editable / read only (the
    API `editable`, in its own project only: shown elsewhere it reads only), public (readers hold `public`) /
    restricted.

  Values of one facet are alternatives (OR), facets combine (AND). A count is
  faceted: the views that would show with that value alone in its facet,
  given the other facets, the search and the activated toggle. "Clear all"
  drops the facets. The groups take up to three columns as the popover
  width allows (two for the paired rights). On a panel of 469 px or less (as the MapX tabs) the button keeps
  its icon and count, and the tabs stack their icon over the label.
- **Virtualised** with `@tanstack/react-virtual` (MIT): rows measured as
  they render (estimated at 70 px for a closed card, 36 px for a group
  header), only the visible rows plus a margin are in the DOM. The list scrolls inside the Project's views tab, on the faded list
  surface, under the search box.

### Accessibility

A **list** of cards (`role="list"`, one `listitem` per row, group headers
included; since only some rows are rendered, each carries `aria-setsize` and
`aria-posinset`: a group among the groups, a view within its group). A group header is a heading holding a button
with `aria-expanded`, named by its label and count. A view card is an
`article` named by its title; its header button is the toggle
(`aria-pressed`: on the map or not), named by the title and type and
described by the badges. Both names equal the visible text (WCAG 2.5.3).

Why a list and not a tree (as before 2026-11-27): an open card holds
controls (legend classes, actions, settings), which an ARIA tree may not
contain. The group buttons and view toggles still form one roving tab stop,
so hundreds of views do not mean hundreds of tab stops; Tab from a toggle
enters its open card.

| Key                          | Action                                                  |
| ---------------------------- | ------------------------------------------------------- |
| Tab                          | Search box, then the list (one tab stop: the last focused row), then the open card of that row |
| ArrowDown in the search box  | Into the list                                           |
| ArrowUp / ArrowDown          | Previous / next row                                     |
| Home / End                   | First / last row                                        |
| ArrowRight (ArrowLeft in RTL)| Unfold a group; on an unfolded group, its first view    |
| ArrowLeft (ArrowRight in RTL)| Fold a group; on a view, its group                      |
| Space / Enter                | View: on or off the map. Group: fold or unfold          |
| Alt + ArrowUp / ArrowDown    | Move the row among its siblings ("List order")          |
| Shift + F10, context menu key| The list menu of the row                                |

Arrow keys inside an open card belong to its controls (sliders, lists).

The focused row is always rendered (custom `rangeExtractor`), so focus
survives scrolling it out of view. A keyboard move focuses a rendered row at
once and scrolls it into view; a row not rendered yet gets focus right after
the render that adds it.
Right-to-left follows the language (ar, fa, ps).

## List order

Legacy `nested_list` and `states_views`: the order of the views and their
nested groups is central in MapX. The project keeps one **list state**, a
flat list in order (`[{id, type: "item" | "group", group, title?, color?,
collapsed?}]`, `group` the parent group id or `root`), served with the
views (`GET /api/projects/{id}/views` answers `{views, state}`;
`crates/api/src/views_state.rs`). Views missing from the state come first
(new views on top, as legacy). Items of views the caller does not list stay
in the state, hidden: a member's private view keeps its place when an admin
saves; the API drops items of views that no longer exist when saving. The
state holds view ids only (as legacy), never titles.

- **This browser's copy.** Any change is kept in this browser per project
  (`localStorage` `mapx:views-state:<project>`, legacy "save this state
  locally") and shown instead of the project's, with an undo history (50
  steps) and a reset to the project's state.
- **Drag and drop** over the whole list: press a view toggle or a group
  header and move (6 px threshold). A line shows where the row lands: before
  or after a view (by half), before a group (its top quarter) or into it
  (highlighted, first). A group moves with its content, never into itself.
  The list scrolls near its edges; Escape cancels; the release is not a
  click. Rows slide to their new place (200 ms, none with reduced motion).
- **List menu** (right click, the context menu key or Shift+F10 on a row; on
  the empty list, the root): on a group, its settings (title in the
  interface language, colour, default the theme text colour as legacy;
  folded by default), a new group inside, removal (its content goes to its parent, in place); on a
  view, a new group holding it; move to top, up, down, bottom among the
  siblings; sorts within the group (title a–z, z–a; date new–old, old–new:
  views by modification, groups by creation); undo, reset, groupless mode
  (all views flat in their order, per project in this browser).
- **Keyboard**: Alt + Up / Down moves the focused row among its siblings.
  Each move is announced in a polite live region.
- **Off while filtered.** Moves, sorts and drags are off while a search, a
  facet or "Filter activated views" narrows the list, and in groupless mode:
  a position among hidden rows would be ambiguous. The menu then offers the
  group settings and the list state (undo, reset, groupless) only, and says
  why the rest is off.
- **Folding.** A group's "folded by default" is part of the state (saved in
  the project by admins); folding a group in the list is the user's, for
  the session.
- **Focus.** Closing a menu or the group dialog puts focus back on its row.
  On fields and links inside a card, a right click keeps the browser's menu.
- **Temporary views** (added from the catalog, docs/search.md) are listed
  first and are never part of the state.
- **Saved in the project** by admins: toolbox "Save views list state"
  confirms, then `PUT /api/projects/{id}/views-state` `{state}`; the
  saved state becomes the project's for everyone and the local copy is
  dropped. The API validates the state (ids `[A-Za-z0-9_-]{1,64}`, no
  repeat, a parent group listed before its content, known keys only, a hex
  colour or none, at most 10 000 entries) and replaces the `default` state,
  other legacy states kept.

Accessibility: list items carry `aria-level`; the list is described by the
hint "Drag to reorder; Alt + arrow keys move it." when moves are on.

## Map

`map-layers.ts` keeps the map equal to the active views, in activation
order: per view a GeoJSON source `mx-view-src:<id>` holding the view extent
as a polygon, a fill layer `mx-view-fill:<id>` and an outline layer
`mx-view-line:<id>`, inserted under the basemap labels. One prefix per kind,
ended by a colon, so no view id can produce another view's id (`a` and
`a-outline` would collide with plain suffixes). A view without a valid extent
gets no placeholder. The colour is a `chart` token picked from a hash of the
view id, so a view keeps the same slot in both themes; a theme switch sets
the paint in place (no style reload). Calls before the style has loaded wait
for `style.load`; unmounting removes every placeholder.

The active ids live in a small external store (`createActiveViews`, read
with `useSyncExternalStore`), not in the map: the panel and the map both
follow the store.

## Dashboard

The dashboard (`web/src/dashboard/`) shows the widgets of the active views,
in activation order, in the bottom end corner.

**Panel:**
- It uses `DashboardPanel` from the library.
- Its handle merges with it as the map controls do: attached above, end edge, transparent surface.
- The feature popup sits on its start side.
- Without widgets there is neither panel nor handle.

**Widgets.** A widget is a `WidgetSpec`: a kind, a width, a height, and `opens` (it opens the dashboard when its view is switched on). The widgets of a view come from two places:
- **Its type:** `ViewTypeModule.widgets(view)` gives typed built-in widgets, React components registered by kind in `registry.ts` and loaded lazily when they are heavy. The first one comes with the zartigl views (the 4D cube card; see "Zartigl views").
- **Its stored MapX 1 dashboard (`data.dashboard`, `legacy.ts`):**
  - Each widget keeps its size: legacy pixels are mapped onto the grid spans and card heights.
  - Disabled widgets and disabled dashboards are left out.
  - Its layout (`vertical`, `horizontal`, `fit`/`auto`) and `panel_init_close` are kept.
  - Its script is never decoded or run. The card says so in a note, and the sandbox decides its future (TODO 7b, docs/user-code.md).

**Lifecycle:**
- A widget is mounted when its view is switched on and unmounted when it is switched off.
- Closing the panel hides the widgets but keeps them mounted, so a player keeps playing.
- A widget that throws shows an error in its own card; the others and the map go on.
- An unknown kind shows a note.

## M4: the real API

1. Done: the list comes from the API ("API" above).
2. `map-layers.ts`: replace the placeholder with the real view layers (tile
   sources and styles by view type), keeping the `ViewLayers` contract
   (`sync`, `recolour`, `dispose`).
3. Categories: switch `categoryOf` to the project's view categories once
   they are imported.

## Tests

- `decode.test.ts`: importer outputs and unchecked shapes, bigint ids.
- `model.test.ts`: text fallback (any tag), folding (Bengali kept), grouping and sorting, search,
  flat rows, keyboard actions (RTL included), fixtures, a 1000-view filter
  budget.
- `types.test.ts`: the type against docs/schema.md.
- `map-layers.test.ts`: fake map; add, remove, order under labels, recolour,
  waiting for the style, dispose, no extent, ids that extend one another.
- `web/src/views/tools.test.ts`, `ViewsPanel.test.tsx`, `crates/api/tests/tiles.rs`:
  extents (stored, raster bounds, source table), the view card (description,
  action bar per type, legend filter, settings inline), zoom.
- `web/e2e/projects.spec.ts`: the action bar of the seeded view zooms to
  Switzerland; Tab enters the open card; inline settings filter by value
  (axe); a legend class filters the drawn features.
- `web/src/map/raster.test.ts`: decoding of raster sources.
- `web/e2e/projects.spec.ts`: the seeded raster view `MX-DEV-V-RASTER`
  requests its tiles and shows its legend image (both answered by the spec).
- `web/src/map/vector-style.test.ts`: decoding, classes and bounds,
  categories, nulls, order, icons and patterns, zoom sizes, custom style,
  outlines; every layer checked against the MapLibre style spec.
- `web/e2e/projects.spec.ts`: the seeded `MX-DEV-V-PUBLIC` (source
  `mx_dev_places`) draws its three places from the tiles; its legend shows
  in its card.
- `crates/api/tests/tiles.rs`: attributes of the view only, features by
  tile, empty tiles, bounds, read rules.
- `crates/api/tests/views.rs`: the views each caller reads (guest, granted
  user, member, publisher, admin, root), shared and external views, the
  latest version only, the row shape, 404 and `no-store`.
- `ViewsProvider.test.tsx`: loading per project, reload after a sign-in or
  sign-out, map cleared on a project switch, late answers aborted, errors.
- `ViewsPanel.test.tsx` (jsdom with mocked sizes): grouping, search, count,
  empty, loading and error states, broken rows, search-time folding, toggling with a
  fake map, keyboard (re-entry from the search box), the clipped-title
  tooltip, axe, and with 1000 views: fewer than 80 rows in the DOM, End
  reaches and toggles the last view, the focused row survives scrolling,
  every rendered view owned by its rendered header (two views on), filtering
  time.
- `web/e2e/projects.spec.ts`: the seeded dev views (npm run stack:seed) as
  a guest, the list following a project switch and back.
- `web/e2e/views.spec.ts` (Chromium, real map, `?views=fixture`): keyboard-only search,
  navigation and toggling with the layer and source checked on the map and
  the placeholder drawn; theme switch keeping layers and changing their
  colour; 1000 views: bounded DOM, smoothness (the list scrolled to the end
  one step per frame; frame times median under 50 ms and 95th percentile
  under 120 ms, generous for headless software GL; about 17 / 28 ms locally),
  End on the exact last generated view with its exact positions, toggling
  it, focus kept once the list is back at the top, the exact "forest" count
  within 500 ms; the 400 px sheet; axe (contrast included) in light and
  dark.
