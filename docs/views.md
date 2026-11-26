# Views panel

The left panel of the map shell ("Project's views") lists the views of the
project, grouped by category, with a search by title and a toggle that puts
a view on the map. Until the API serves views (M4) the list comes from a
fixture and the map shows a placeholder per view. Code: `web/src/views/`.

| File               | Role                                                                 |
| ------------------ | -------------------------------------------------------------------- |
| `types.ts`         | `View`: a row of `views_current` (docs/schema.md, "View shape")      |
| `fixture.ts`       | Hand-written views and the seeded generator; its own lazy chunk      |
| `source.ts`        | Where the list comes from (`loadViews`), `?views=N` in dev           |
| `model.ts`         | i18n text, search, grouping, flat row model, keyboard navigation     |
| `store.ts`         | Active views (external store) and the `ViewsContext`                 |
| `map-layers.ts`    | Placeholder source and layers per active view                        |
| `ViewsProvider.tsx`| Loads the list, holds the store, keeps the map in step               |
| `ViewsPanel.tsx`   | Search box, count, virtualised tree                                  |

## Types and the schema

`View` mirrors one row of `views_current`: column names in camelCase
(`project_id` → `projectId`), with two renames, `view_id` → `id` (the stable
id) and `id` → `versionId` (the version, legacy `pid`); `modified_at` is an
ISO 8601 string. The `data` document keeps its stored keys (`title`,
`abstract`, `classes`, `collections`, `projects`, `style`, `geometry`,
`source`, `_legacy`). No API naming convention is documented yet; M4 either
serves this shape or maps to it in `source.ts`.

i18n fields (`title`, `abstract`) are `Partial<Record<Language, string>>`.
`resolveText` follows the interface rule (language, then English) and then
takes any other language with a text, since a view title may exist in one
language only; the text keeps its language (`lang`, `dir="auto"` on the
title), so an Arabic-only title reads right to left inside an English list.

`types.test.ts` reads the two tables of the "View shape" section of
docs/schema.md and compares them with `Required<View>` and `Required<ViewData>`
samples: tsc rejects a sample that misses or adds a field, the test rejects a
sample that differs from the documented columns and keys.

**Category.** The schema has no per-project category of a view (legacy
"categories" were a user-made grouping saved in the project view states,
not imported yet). The panel groups by the first entry of `data.collections`
(the legacy collections, also used by the legacy filters); views without one
go to "Other views", listed last. Groups sort by name, views by title, in the
collation of the current language.

## Fixture

- `HAND_WRITTEN`: 20 made-up views in five collections plus two without one,
  the four view types, titles in one to four languages (including an
  Arabic-only and a French-only title), each with a legacy extent.
- `generateViews(n, seed = 1)`: `n` views from word lists (some with a French
  title), twelve collections and some without one, random extents;
  deterministic per seed (mulberry32).
- Dev and e2e servers only: `/?views=1000` loads 1000 generated views
  (`fixtureSize`, up to 10 000). `import.meta.env.DEV` is false in a build,
  so the parameter does nothing there.

The fixture is its own chunk, loaded with a dynamic import like the API
answer will be.

## Panel

- **Search**: labelled search box ("Search views by title"); matches every
  word of the query against the title shown (current language with
  fallback), ignoring case and diacritics (`foldText`). A polite live region
  announces "Views shown: n of total". No match shows "No views found".
- **Groups**: header with the name and the number of views shown, folded and
  unfolded by click or keyboard.
- **Rows**: title (truncated, full text as tooltip), type badge, and a switch
  drawn with the Switch classes. The row itself is the control.
- **Virtualised** with `@tanstack/react-virtual` (MIT): fixed 40 px rows,
  only the visible rows plus a margin are in the DOM. The list scrolls inside
  the panel under the search box (`SidePanel` `bodyClassName`).

### Accessibility

A WAI-ARIA **tree**, flat in the DOM: group rows are `treeitem`s at
`aria-level` 1 with `aria-expanded`, view rows at level 2 with `aria-checked`
(on the map or not). Since only some rows are rendered, each row carries
`aria-setsize` and `aria-posinset` for the whole list. Names come from the
row text (title and type, or name and count), so the visible label is the
accessible name.

Why a tree: the list is grouped and folded (tree semantics), each view has a
binary state (`aria-checked` on `treeitem`), and a single composite with a
roving tab stop works under virtualisation. A list of native checkboxes would
put hundreds of tab stops in the page and has no folding semantics; a grid
adds columns the panel does not have.

| Key                          | Action                                                  |
| ---------------------------- | ------------------------------------------------------- |
| Tab                          | Search box, then the list (one tab stop: the last focused row) |
| ArrowDown in the search box  | Into the list                                           |
| ArrowUp / ArrowDown          | Previous / next row                                     |
| Home / End                   | First / last row                                        |
| ArrowRight (ArrowLeft in RTL)| Unfold a group; on an unfolded group, its first view    |
| ArrowLeft (ArrowRight in RTL)| Fold a group; on a view, its group                      |
| Space / Enter                | View: on or off the map. Group: fold or unfold          |

The focused row is always rendered (custom `rangeExtractor`), so focus
survives scrolling it out of view; keyboard moves scroll the row into view.
Right-to-left follows the language (ar, fa, ps).

## Map

`map-layers.ts` keeps the map equal to the active views, in activation
order: per view a GeoJSON source `mx-view-<id>` holding the view extent
(`data.geometry.extent`, the world when absent) as a polygon, a fill layer
`mx-view-<id>` and an outline layer `mx-view-<id>-outline`, inserted under
the basemap labels. The colour is a `chart` token picked from a hash of the
view id, so a view keeps the same slot in both themes; a theme switch sets
the paint in place (no style reload). Calls before the style has loaded wait
for `style.load`; unmounting removes every placeholder.

The active ids live in a small external store (`createActiveViews`, read
with `useSyncExternalStore`), not in the map: the panel and the map both
follow the store.

## M4: the real API

1. `source.ts`: replace the fixture import with a fetch of the project's
   views returning `View[]` (or mapped to it); keep `?views=N` for dev.
2. `map-layers.ts`: replace the placeholder with the real view layers (tile
   sources and styles by view type), keeping the `ViewLayers` contract
   (`sync`, `recolour`, `dispose`).
3. Categories: switch `categoryOf` to the project's view categories once
   they are imported.

## Tests

- `model.test.ts`: text fallback, folding, grouping and sorting, search,
  flat rows, keyboard actions (RTL included), fixtures, a 1000-view filter
  budget.
- `types.test.ts`: the type against docs/schema.md.
- `map-layers.test.ts`: fake map; add, remove, order under labels, recolour,
  waiting for the style, dispose.
- `ViewsPanel.test.tsx` (jsdom with mocked sizes): grouping, search, count,
  empty and loading states, toggling with a fake map, keyboard, axe, and with
  1000 views: fewer than 80 rows in the DOM, End reaches and toggles the last
  view, the focused row survives scrolling, filtering time.
- `web/e2e/views.spec.ts` (Chromium, real map): keyboard-only search,
  navigation and toggling with the layer and source checked on the map and
  the placeholder drawn; theme switch keeping layers and changing their
  colour; 1000 views (bounded DOM, scrolling to the end, End and toggle,
  focus kept, filter under 500 ms); the 400 px sheet; axe (contrast
  included) in light and dark.
