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

Tailwind names keep the shadcn vocabulary, bound to MapX variables:

| Tailwind | MapX variable |
|---|---|
| `background`, `card`, `popover` | `--mx_ui_background` |
| `foreground` (and `*-foreground` on surfaces) | `--mx_ui_text` |
| `muted-foreground`, `faded` | `--mx_ui_text_faded` |
| `muted`, `surface-faded` | `--mx_ui_background_faded` |
| `accent`, `secondary`, `surface-contrast` | `--mx_ui_background_contrast` |
| `surface-accent` | `--mx_ui_background_accent` |
| `surface-transparent` | `--mx_ui_background_transparent` |
| `border`, `input` | `--mx_ui_border` |
| `primary`, `link`, `brand` | `--mx_ui_link` |
| `ring` | `--mx_ui_input_accent` |
| `highlight` | `--mx_ui_highlighter` |
| `destructive`, `success`, `warning` | `--mx_ui_message_*` (theme-independent) |
| `view-vt` … `view-cc` | `--mx_ui_view_*`, view type colours (theme-independent) |

Hover and active fills mix the base colour with the text colour
(`color-mix` in `index.css`), so they follow every theme. Components use
these utilities only: `web/src/components/tokens-only.test.ts` fails on any
colour literal in a component.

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
| Floating window | `web/src/components/floating-window.tsx` | legacy mx-window, board 04 modal grammar: not modal, moved by its title bar and resized by its corner grip (pointer drag, one pointer at a time; arrow keys on both; a click on either shows four step buttons, the single-pointer way, WCAG 2.5.7), maximize / restore, kept inside even a viewport smaller than its minimum, kept 15 px inside the viewport, Escape closes, focus back to the opener; content clipped with `clip-path` (Chromium paints long composited scrollers past `overflow: hidden`). For tables, metadata and other readings beside the map |
| Feature popup | `web/src/components/feature-popup.tsx` | 04, 05: one block per view, `[ No value ]` |
| Theme toggles | `web/src/theme/ThemeToggle.tsx` | 06: dark / vegetation / water as map controls |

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
| Toast        | `web/src/components/ui/toast.tsx`, `toaster.tsx`, `web/src/lib/toast.ts` | MIT / GPL | Radix Toast; `toast()` queue |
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
panel, splitter, toaster) and every test live outside `ui/` under GPL.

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

**Toasts.** Mount `<Toaster />` once (the app does). The app does not call
`toast()` itself: toasts are the short previews of the notification center
(below); the gallery shows them alone.

### Notifications

One way to tell the user something (legacy `notif_center/`): `notify()` and
`task()` from `web/src/notifications/` (`index.ts`, `center.ts`), callable
from anywhere.

- `notify({ title, description?, level?, project?, preview?, history? })`:
  `level` info, success, warning or error; `project` defaults to the open one
  (`null`: account and app notes, shown in every project); `history: false`
  for passing hints ("coming soon", "copied").
- `task({ title, project?, preview? })` returns a handle for a job:
  `update({ progress })` (0–100, or null while no percentage is known),
  `line(key, text, { level?, progress? })` for its steps or items (a file of
  a drop), then `done()` or `fail()` once. Local files dropped on the map
  report reading (a percentage), checking, saving, and their end.
- **Panel:** the bell (board 05, region 4) with the unread count and a
  turning ring while a job runs; open, the panel sits above it, attached
  (`PanelHandle attached above`), with the notes newest first: icon by level
  or state, time, description, lines, progress bars (`role=progressbar`,
  `aria-valuenow` when known), 20 at first and older ones as the list
  scrolls (or "Show older"), "Clear". Opening marks them seen.
- **Previews:** a new note and the end of a job show a toast (errors in the
  destructive variant); progress steps never do.
- **History** in this browser (IndexedDB `mapx-notifications`): by project,
  plus the notes of no project, at most 1000 each; a running job is written
  at most once a second and at its end; a job left running by a closed page
  shows as stopped. Without IndexedDB, the page keeps them until it closes.
- **Server jobs** (uploads, docs/uploads.md) come from their own rows: the
  caller's uploads of the open project for publishers and admins, read when
  the project opens, every two seconds while one runs, and when
  `refreshServerJobs()` says one started; never stored in the browser.

### Gallery

`/gallery` (a lazily loaded chunk, `web/src/gallery/`) shows every component
in every state, in a light and a dark column side by side, plus the theme
switch for the page. Labels are plain English: it is a developer page, not
translated. Hover, active and focus are drawn at rest with
`data-force-state="hover|active|focus-visible"` on a sample (it applies to
its descendants too): `index.css` extends those variants to the attribute
inside `[data-gallery]` only, so the samples use the components' own classes
and the attribute does nothing in the product. Open surfaces (select, menu,
dialog, popover, tooltip, toast) appear as inert static previews built from
the components' exported classes, next to the live control that opens them.

Every sample carries a `data-state-id` listed in `web/src/gallery/sections.ts`
(`GALLERY_STATES`). The unit test and `web/e2e/gallery.spec.ts` check that
each theme column renders exactly that inventory. The e2e test also checks the
column tokens and shadcn aliases against the page theme, runs axe (colour
contrast included) with the page in light and dark and with each floating
component open, checks the switch in forced colours and a dialog on a short
viewport, and attaches full-page screenshots to the test report.

### Adding a component

1. Write the test first in `web/src/components/<name>.test.tsx`: behaviour
   plus `expect(await axeViolations()).toEqual([])`.
2. shadcn/ui-derived: `web/src/components/ui/<name>.tsx` with the two-line
   MIT header of `button.tsx`; MapX's own: `web/src/components/<name>.tsx`
   with the GPL header.
3. Use tokens only, `focusRing` for focus, `usePortalContainer()` for any
   portal, translated texts (`t()`) for built-in labels.
4. Add the section and its states to `web/src/gallery/sections.ts`, then a
   sample per state in `web/src/gallery/Specimens.tsx` (`sid(...)`).
5. A new npm package needs `node scripts/npm-licenses.mts --write`.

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
