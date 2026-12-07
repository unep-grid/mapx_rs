# Design system

The interface follows the MapX design boards (`_design_ref/mapx_contact_01…08`,
D-15 in [decisions](decisions.md)); the map follows the MapX style
([map.md](map.md), D-14). Neither invents colours: both read the eight MapX
themes.

## Colours

The eight themes (classic, color, tree, water × light, dark) live in
`web/src/mapx-style/themes/*.json`, verbatim from mapx-style. Each gives the
interface colours (`mx_ui_*`, board 01) and the map colours (`mx_map_*`).

| File | Role |
|---|---|
| `web/src/mapx-style/css.ts` | `mx_ui_*` entries → `--mx_ui_*` CSS variables |
| `web/src/theme/theme-css.ts` | Renders `themes.css`: one variable block per theme, keyed by `data-mx-theme` |
| `web/src/theme/themes.css` | Generated; never edit (`npm run tokens -w web`, drift caught by a test) |
| `web/src/index.css` | Tailwind names bound to the variables (`@theme inline`), MapX constants |
| `web/src/theme/controller.ts` | Theme state: preference, persistence, toggles, subscriptions |

### Tokens

Each theme key has exactly one Tailwind name (`web/src/theme/tokens.ts`), so
a theme decides every interface colour and the theme manager can say what each
key paints. `web/src/theme/tokens.test.ts` checks `index.css` against it and
fails on a retired synonym (`card`, `popover`, `secondary`, `faded`, `input`,
`link`, `link-soft`, `brand`, `surface-faded`, `surface-contrast`,
`primary-foreground`, `*-foreground` on a surface) anywhere in the sources.

| Theme key | Tailwind | Paints |
|---|---|---|
| `mx_ui_text` | `foreground` | Text, icons; text on a filled control |
| `mx_ui_text_faded` | `muted-foreground` | Labels, hints, axes; the outline of an unchecked checkbox |
| `mx_ui_border` | `border` | Separators, frames, button, badge and field borders (legacy `.btn`) |
| `mx_ui_background` | `background` | Surfaces: cards, windows, menus, popovers; text on `primary` and `ring` fills |
| `mx_ui_background_faded` | `muted` | The quiet ground: groups, chips, tracks |
| `mx_ui_background_contrast` | `accent` | Hover and pressed fills |
| `mx_ui_background_accent` | `surface-accent` | Not used yet |
| `mx_ui_background_transparent` | `surface-transparent` | Panels over the map |
| `mx_ui_link` | `primary` | Links, the main action |
| `mx_ui_input_accent` | `ring` | Focus, checked checkbox and switch (legacy `accent-color`), pressed tools |
| `mx_ui_highlighter` | `highlight` | A found or flashed item |
| `mx_ui_shadow` | — (`--shadow-*` in `index.css`) | Shadows |
| `mx_ui_hidden` | — | Not used |

Derived (mixes of theme keys, so they follow every theme): `primary-hover`,
`primary-active`, `primary-soft`, `accent-hover`, `accent-active`,
`destructive-hover`, `destructive-active`. Fixed (not in the themes yet):
`destructive`, `destructive-foreground`, `success`, `warning`, `view-*`.
Components use these utilities only: `web/src/components/tokens-only.test.ts`
fails on any colour literal in a component.

Theme-independent values (view type colours, message colours, the card
shadow `0 0 14px var(--mx_ui_shadow)`) come from the MapX design reference
(legacy `mx_variables.css`) and are declared once in `index.css`; the map
needs concrete view colours, so `web/src/theme/view-colors.ts` repeats them
and a test keeps both equal.

## Switching themes

The preference is a theme id or `system` (default: color_light / color_dark
after the OS), stored per browser under `mapx:theme`. The dark, vegetation
and water toggles of the map controls flip one flag of the current theme
(board 06). Switching sets `data-mx-theme` and `data-theme` on `<html>`:
only CSS variables change, and the map restyles in place. An inline script
in `index.html` sets the same attributes before the first paint; without
it, `themes.css` follows the system preference.

Any element can carry `data-mx-theme`: the gallery draws a light and a dark
column side by side that way.

## Accessibility

Keyboard focus is a solid 2 px outline in the `ring` colour
(`--mx_ui_input_accent`), offset by 2 px (`focusRing` in
`web/src/lib/focus.ts`); outlines stay visible in forced-colors mode.
Toggles never rely on fill alone (a border stays in forced colors).

Contrast: the published MapX palette is below WCAG AA for faded text (2.8:1
light, 3.9:1 dark) and MapX blue link text on white (2.4:1). Fixing it is
deferred (TODO.md); until then e2e axe runs without `color-contrast`
(`web/e2e/lib/axe.ts`), the only rule excluded.

## Components

The **MapX UI Gallery** (`/gallery`, `npm run gallery -w web`) is the single live
oracle for every UI component and theme in MapX: one scrollable page showing all
8 MapX themes (UI + live `MapxStyle` basemap preview) and every library element
from `web/src/components/` via its `*.gallery.tsx` entry. The test suite fails
if any library export is missing from `/gallery` (`web/src/gallery/entries.test.tsx`).
Never invent, copy, or restyle a component in a feature — add it to
`web/src/components/` and `/gallery` first.

Components follow the MapX boards (02 typography, 03 iconography, 04
components): Noto Sans in one weight (400) with the measured size scale
(`text-title`, `text-body`, `text-control`, `text-small`, `text-attribution`,
`text-meta`); soft borderless cards (`cardClass` in `web/src/lib/surface.ts`:
radius 10, shadow `0 0 14px var(--mx_ui_shadow)`, padding 5); quiet
bordered buttons; compact bordered inputs. Primitives are shadcn/ui built on
`radix-ui` for their behaviour and accessibility; their look is MapX. Icons
are lucide, named by MapX role in `web/src/components/icons.ts`.

UI fonts are self-hosted (`@fontsource/noto-sans`, `-arabic`, `-bengali`,
`-sc`, weight 400, SIL OFL 1.1), loaded in `main.tsx`; their
`unicode-range` faces mean a page downloads only the scripts it shows.

### MapX components

| Component | File | Board |
|---|---|---|
| Map control button, control group | `web/src/components/map-control.tsx` | 03, 05: 40 px circle, filled = active toggle; 2 columns, 120 px, padding 10, gap 5 |
| Panel handle | `web/src/components/panel-handle.tsx` | 05: 40 × 40, radius 10, `aria-expanded` / `aria-controls`, optional counter; `attached`: merged with its open panel (below) |
| View item, ring toggle, badges, action bar | `web/src/components/view-item.tsx` | 03, 04: ring in the view type colour (3 px, 5 px when on or hovered), muted badges |
| List button, list group | `web/src/components/list-button.tsx` | 04: Toolbox rows, label first, icon last; `reason`: unavailable but focusable (aria-disabled), the reason as a tag ("Soon", "Admins", "Sign in"…) that describes it |
| Floating window | `web/src/components/floating-window.tsx` | legacy mx-window, board 04 modal grammar: not modal, moved by its title bar and resized by its corner grip (pointer drag, one pointer at a time; arrow keys on both; a click on either shows four step buttons, the single-pointer way, WCAG 2.5.7), laid out on the left half, the right half or the whole screen (toggles; again: back to its place; kept on a viewport resize; moved or sized by hand: free again), 52 px title bar (title on the left, 32 px round layout buttons, close apart), padded body (`WindowBody`: 24 × 20 px, scrolling; `flush` for tables and code, `fixed` when parts scroll themselves), kept inside even a viewport smaller than its minimum, kept 15 px inside the viewport, Escape closes, focus back to the opener; content clipped with `clip-path` (Chromium paints long composited scrollers past `overflow: hidden`). For tables, metadata and other readings beside the map |
| Feature popup | `web/src/components/feature-popup.tsx` | 04, 05: one block per view, `[ No value ]` |
| Theme toggles | `web/src/theme/ThemeToggle.tsx` | 06: dark / vegetation / water as map controls |
| Chip picker | `web/src/components/chip-picker.tsx` | legacy selectize with remove buttons: a multiple choice that scales; the chosen as removable chips in the field, then a search box; fixed options (groups) and server results (projects, users: never a full list), ARIA 1.2 combobox, the list in the flow (a window never clips it), Backspace removes the last chip, Escape closes the list only |
| Search browser | `web/src/components/search-browser.tsx` | legacy source browser (D-24): the one search engine of pickers; search box (combobox owning the list, 200 ms debounce, stale answers aborted), filters and sort in a popover (choices with counts from the facets, ranges of dates or numbers, Clear filters), preview of the row in hand, count as a live status, rows of an icon, a title and one line of facts, pages added by Show more. Knows no entity: a resolver gives the search, the filters and the rows |
| Coverage thumbnail | `web/src/components/coverage-thumbnail.tsx` | where something is on Earth, as a thumbnail: a plain world frame in degrees (equator, prime meridian), the extent placed in it and, with a grid, the cells that hold features, darker where they are many (square-root scale); never smaller than 3°; a locator without basemap or tiles (preview of the source picker) |
| Picker field, search picker | `web/src/components/picker-field.tsx` | a field whose choice is made in its own window: the chosen as removable chips, a Choose… button, a `FloatingWindow` drawn on the page (640 × 520, centred); `SearchPicker`: its window is a search browser, Cancel keeps the choice, Select or a double click applies it |
| Form fields | `web/src/components/form-fields.tsx` | 08: long forms as one column of labelled fields: `FormSection`, `TextField`, `SelectField`, `CheckRow`, `SwitchRow` (a setting applied at once: live preview, map option), `I18nField` (English and the interface language, the others folded), `CheckList` (a short fixed list of checkboxes, checked first; for long lists use the chip picker); hints and errors tied by `aria-describedby`. Used by the project settings and the view editor |
| Segmented control | `web/src/components/segmented-control.tsx` | one choice among two to five, all shown (mode, method): muted track, chosen segment raised; Radix toggle group, always one chosen |
| Colour field | `web/src/components/colour-field.tsx` | a map data colour and its opacity: swatch (half at the opacity) → popover with palette swatches, hex, system picker, opacity slider; `swatch` for dense rows, `field` for forms |
| Symbol picker | `web/src/components/symbol-picker.tsx` | a MapX sprite or none: square trigger showing the symbol → searchable grid, one tab stop, arrow keys |
| Palette picker | `web/src/components/palette-picker.tsx` | ColorBrewer and Viridis ramps (`web/src/map/palettes.ts`, d3-scale-chromatic) as a scrolling radio group |
| Sortable list | `web/src/components/sortable-list.tsx` | ordered editable rows: grip handle (drag, Arrow up / down), row menu (Move up / down, then the row's actions), moves announced; no button strip |
| Sectioned body | `web/src/components/section-nav.tsx` | a long editor as one scroll of titled sections with a rail (scroll spy, jump); links above in narrow windows. Separation by space and titles, not boxes. Side panel keeps its soft Tabs |

#### Search and pickers

Three levels, never a fourth (D-24):

- a short fixed list (ten options at most): `Select`;
- a local list of dozens (attributes of one source, countries, EPSG):
  `SearchSelect`, its list in the flow;
- anything searched on the server among hundreds or thousands, or that
  needs facts, filters or a preview to be told apart (sources, users,
  attributes with statistics): `SearchPicker`, whose window is the
  `SearchBrowser`, fed by a resolver.

A new entity to pick is a new resolver, not a new component: the browser is
never copied or restyled in a feature. Sources are picked through the one
source picker everywhere (`SourcePicker`: toolbox, view editor, joins); a
test forbids the source search anywhere else. Projects keep their
own picker.

The style window (`web/src/views/ViewStyleEditor.tsx`, `views/style/`) is
built from these: header (attribute styled, geometry, range, Live preview
switch), sectioned body (rules, missing values, legend, outline, zoom,
custom layer), Auto style in its own window (classes from
`GET …/views/{v}/classes`: Jenks, quantile, equal, head/tail).

#### Windows

Every editor (view, style, code, dashboard, story…) and every large
reading (attribute tables, metadata, the upload manager) opens in its own
`FloatingWindow`, over the map, never inline in the views list (user,
2026-11-29). Windows are independent, as in a desktop app
(`web/src/components/window-stack.ts`): several open at once; the one used
(pointer down or focus inside) comes to the front; a new one opens above
the others, 24 px aside from the last; the same item opened again (a
view's editor) brings its window to the front, focused (`focusRequest`).
Windows draw between z-30 and z-49, under menus and popovers (z-50); past
19 open windows the topmost share a layer. An editor window with changes not
saved asks before it closes, whatever the way out (Close, its title bar,
Escape): keep editing (focused) or close without saving
(`components/discard-bar.tsx`).
Legacy had one modal at a time: a Shiny limit, not a design. The window grammar
(legacy `mx-window`, user 2026-11-30) is the same everywhere: title bar with
the layout buttons (left half, right half, maximize: the expand / compact
toggle) and close; a body with the one padding (`WindowBody`), fields 20 px
apart; footer actions on the left, the corner grip on the right.

#### Toolbox

The Toolbox lists every tool of a full legacy project, in its groups
(Spotlight configuration, Views, Sources, Projects, Utilities, Theme
configuration; `web/src/shell/ToolboxTab.tsx`), whoever looks: a tool is
active, or unavailable with its reason as a tag, the access it needs first
("Sign in", "Project creators", "Publishers", "Admins", "Root"), then
"Soon" for a later milestone. Everyone sees where a tool lives and who may
use it. No gadgets: the side panel resizes from its edge (drag, arrow keys,
or a click that shows narrower / wider buttons, WCAG 2.5.7), not from the
Toolbox.

#### Attached panel (reference pattern)

The map controls are the reference for every floating panel that a handle
opens: the handle (`PanelHandle attached`) and its panel are one surface on
`--mx_ui_background_transparent`, without gap or shadow, the panel's corner
under the handle square, and a 10 px concave curve on the handle's inner side
(`index.css`, mirrored in right-to-left). Open, hover fades the icon instead
of inverting the shape. To reuse for (user, 2026-11-27):

- legends of static pages (story maps, dashboards shown read-only);
- dashboard widgets in app mode;
- notifications (done: the panel above its bell, `above`).

### Base components

| Component    | File                                          | Licence | Notes                                         |
| ------------ | --------------------------------------------- | ------- | --------------------------------------------- |
| Button       | `web/src/components/ui/button.tsx`            | MIT     | variants, sizes `sm`/`default`/`lg`/`icon*`   |
| Icon button  | `web/src/components/icon-button.tsx`          | GPL     | `aria-label` required by its type             |
| Input        | `web/src/components/ui/input.tsx`             | MIT     | `aria-invalid` state                          |
| Select       | `web/src/components/ui/select.tsx`            | MIT     | popper position by default                    |
| Checkbox     | `web/src/components/ui/checkbox.tsx`          | MIT     | `checked="indeterminate"` shows a dash        |
| Switch       | `web/src/components/ui/switch.tsx`            | MIT     | system-colour thumb and track border in forced colours |
| Slider       | `web/src/components/ui/slider.tsx`            | MIT     | `aria-label(ledby)` moves to the thumb; a range needs `thumbLabels` |
| Tabs         | `web/src/components/ui/tabs.tsx`              | MIT     | selected tab: fill plus bottom border         |
| Badge        | `web/src/components/ui/badge.tsx`             | MIT     |                                               |
| Dialog       | `web/src/components/ui/dialog.tsx`            | MIT     | translated close label; height capped to the viewport, scrolls inside |
| Popover      | `web/src/components/ui/popover.tsx`           | MIT     |                                               |
| Tooltip      | `web/src/components/ui/tooltip.tsx`           | MIT     | needs the app-root `TooltipProvider`          |
| Menu         | `web/src/components/ui/dropdown-menu.tsx`     | MIT     | non-modal by default (see below)              |
| Panel        | `web/src/components/panel.tsx`                | GPL     | titled region, optional collapse (map panels); `bodyClassName` for a scrolling body |
| Splitter     | `web/src/components/splitter.tsx`             | GPL     | WAI-ARIA window splitter: drag, arrows, Home/End; follows RTL. `SplitterButtons`: narrower / wider buttons, the single-pointer alternative to dragging (WCAG 2.5.7) |

`web/src/app-providers.tsx` wraps the app: theme, Radix `Direction.Provider`
following the active language (Arabic, Persian and Pashto are right to left,
so arrow keys in tabs, sliders and menus follow the reading direction), and
one `TooltipProvider` for shared delays.

**Licence split.** Files in `web/src/components/ui/` are adapted from
shadcn/ui and keep the MIT header and provenance line
(`provenance.test.ts`, `scripts/spdx.sh`, notice in
`web/public/THIRD_PARTY_NOTICES.md`). MapX's own components (icon button,
panel, splitter) and every test live outside `ui/` under GPL.

**Tokens only.** `web/src/components/tokens-only.test.ts` scans the `.tsx`,
`.ts` and `.css` files of `web/src/components/`, `web/src/gallery/` and
`web/src/views/` and
fails on hex colours, colour functions (`rgb()`, `hsl()`, `oklch()`,
`color-mix()`, …), Tailwind palette classes (`bg-red-500`, `text-white`),
arbitrary colour values (`bg-[#fff]`, `bg-[red]`) and properties
(`[color:red]`, `[border:1px_solid_red]`), paint attributes
(`<path fill="red">`, `color={'tomato'}`), colour declarations in style
objects and stylesheets (`border: '1px solid red'`, `color: red;`), alpha
blends of colour utilities (`bg-primary/90`) and the `dark:` variant. Allowed
values are token variables, `currentColor`, `transparent`, `inherit`, `none`
and CSS system colours (forced-colors styling). Its own samples prove the
detector. A missing colour becomes a variable in `index.css` (from a MapX theme or
the MapX constants), never a literal.

**Accessibility.** Focus is the shared `focusRing` outline; highlighted
menu and select items use `itemHighlight` (accent fill plus an inset ring
outline). Each component has a unit test (`web/src/components/<name>.test.tsx`)
with behaviour (keyboard, open and close, values, names) and an axe check
(`web/src/test/axe.ts`, WCAG 2.x A/AA; colour contrast is off in jsdom and
checked in the browser). The menu is non-modal by default: a modal Radix
menu hides the page with `aria-hidden` while it stays focusable. An open
Radix select does the same with no opt-out, and traps focus: the e2e test
keeps `aria-hidden-focus` on and accepts it only on the nodes Radix marked
`data-aria-hidden`, then checks after every key that focus stays inside.

**No toasts.** There is no toast component: what happens is said in the
notification panel (below).

### Notifications

One way to tell the user something (legacy `notif_center/`), and one place
it shows: the notification panel. `notify()` and `task()` from
`web/src/notifications/` (`index.ts`, `center.ts`) can be called from
anywhere.

- `notify({ title, description?, level?, project?, reveal?, history? })`:
  `level` info, success, warning or error; `project` defaults to the open
  one (`null`: account and app notes, shown in every project of their
  owner); a late answer passes the project it started in; `history: false`
  for passing hints ("coming soon", "copied"); `reveal: false` does not open
  the panel.
- `task({ title, project?, reveal? })` returns a handle for a job:
  `update({ progress })` (0–100, or null while no percentage is known),
  `line(key, text, { level?, progress? })` for its steps or items (a file of
  a drop: reading with a percentage, checking, saving, its end), then
  `done()` or `fail()` once.
- **The one place:** a new note, a job's start and end, and the end of a
  server job open the panel on that note (highlighted); progress never does.
  Opened so, it closes again after 10 s unless the pointer or focus is on
  it, or something it shows still runs. Notes are said aloud by the panel's
  live regions (`role=status`, errors `role=alert`), never by toasts (there are
  none).
- **Panel:** the bell (board 05, region 4) with the unread count (no ring while a job runs: its
  progress is in the panel); open, the panel sits above it on the solid surface (`PanelHandle attached above`):
  icon by level or state, time, description (or the job's lines), progress
  bars (`role=progressbar`, `aria-valuenow` when known), 20 per scope at
  first and older ones as the list scrolls (or "Show older"), "Clear".
  Unread: notes changed (made, ended) after the scope was last seen; seeing
  is written at once.
- **History** in this browser (IndexedDB `mapx-notifications`), by owner
  (the signed-in user, or anon) and project, plus each owner's notes of no
  project: another person on the same browser sees none of them. At most
  1000 per scope, pruned when a scope opens. Only the page that made a note
  writes it (progress at most once a second, ends at once); a running job
  beats every 10 s, and one quiet for 30 s (its page closed) shows as
  stopped. Without IndexedDB, the history lasts until the page closes.
- **Server jobs** (uploads, docs/uploads.md) come from their own rows: the
  caller's uploads of the open project for publishers and admins, read when
  the project opens, every two seconds while one runs (again after a failed
  read, cleared on 401 / 403), and when `refreshServerJobs()` says one
  started; never stored in the browser.

## Layout

The shell (`web/src/shell/`, route `/`) follows board 05: the map is the
canvas, full-bleed (`<main>`); all chrome is floating panels pinned to the
corners, 15 px from the edges, so nothing reflows the map. Map details:
[map.md](map.md).

| Region (board 05) | Component | Content |
|---|---|---|
| 1 Side panel, top left | `shell/MainPanel.tsx` | 470 px card: HOME (project title, upper case) and project button; Login and language; tabs Project's views ([views.md](views.md)), Toolbox (`ToolboxTab.tsx`), Catalog |
| 2 Map controls, top right | `shell/MapControls.tsx` | 2-column circle grid: zoom, rotate, north, fullscreen, geocoder, dark / vegetation / water, terrain, aerial, globe, composer, draw, share, report, docs, source, about |
| 3 Panel handles | `components/panel-handle.tsx` | 40 px handles showing or hiding the side panel and the controls |
| 4 Notifications, bottom left | `notifications/NotificationPanel.tsx` | bell handle and its panel above it ("Notifications") |
| 5 Feature popup, bottom right | `shell/FeatureInfo.tsx` | after a map click, one block per active view |
| 6 Attribution, bottom right | `map/MapView.tsx` | single 12 px line on a translucent surface |

Tools that arrive with later milestones (geocoder, draw, spotlight, URL
mirror, theme manager, catalog search) are shown disabled; composer, share,
report, about and login show "Not available yet".

**Wide screens (> 640 px).** The side panel is resizable on its edge (a
WAI-ARIA splitter: drag, arrows, Home / End) and by the narrower / wider
buttons in the Toolbox (single-pointer alternative, WCAG 2.5.7), from 320 px
to 720 px and at most the viewport minus 220 px. Its handle and the
controls handle hide and show each region. "Reset default panel sizes" in
the Toolbox restores 470 px and both regions.

**Narrow screens (≤ 640 px, `NARROW_QUERY`).** The map comes first: the side
panel opens as a full sheet from its handle and Escape closes it, returning
focus to the handle; the map controls also start hidden behind theirs.
Neither choice is persisted. Every target is at least 24 × 24 px and nothing
scrolls horizontally at 400 px.

**Persistence.** `mapx:layout` per browser (`{ version: 2, panel: { width,
open }, controls: { open } }`, `web/src/shell/layout.ts`), validated on
read (other versions or shapes give the default), widths clamped, storage
failures ignored.

**Checks.** `web/src/shell/Shell.test.tsx` (behaviour, persistence, the map
created once, sheets, axe) and `web/e2e/shell.spec.ts`: board-05 metrics at
1600 × 1000 (panel at 15 / 15 and 470 px wide, 40 px handles, controls in
two columns of 40 px circles, bell and attribution in their corners), the
400 px sheet, no horizontal overflow, 24 px targets, resize by keyboard and
by clicks persisted across reload, URL hash, axe in light and dark;
screenshots are attached to the report (no committed baselines).
