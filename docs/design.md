# Design tokens and themes

One token set drives the interface (shadcn/ui on Tailwind v4), the basemap
(MapLibre) and charts (ECharts), so the UI grammar stays uniform. The design
reference boards (`_design_ref/`) inspire the values; they do not dictate them.

## Source of truth

| File                           | Role                                                                    |
| ------------------------------ | ----------------------------------------------------------------------- |
| `web/src/theme/tokens.ts`      | Typed tokens: the only place values are written                         |
| `web/src/theme/tokens.css`     | Generated CSS custom properties; never edit by hand                     |
| `web/src/theme/css.ts`         | Renders `tokens.css` from `tokens.ts`                                   |
| `web/src/theme/contrast.ts`    | WCAG 2.2 contrast maths and the list of checked pairs                   |
| `web/src/theme/controller.ts`  | Theme state outside React: preference, persistence, subscriptions       |
| `web/src/theme/ThemeProvider.tsx`, `useTheme.ts`, `ThemeToggle.tsx` | React binding and the light / dark / system switch |

After changing `tokens.ts`, run `npm run tokens -w web`. The test
`css.test.ts` fails when `tokens.css` differs from what `tokens.ts` renders,
so the two cannot drift.

## Token groups

Every token becomes a `--mx-<group>-<name>` CSS variable (camelCase names are
kebab-cased). The generated `@theme inline` block binds them to Tailwind, so
components use ordinary utilities.

| Group       | Example variable                | Tailwind utility          | Themed |
| ----------- | ------------------------------- | ------------------------- | ------ |
| `color`     | `--mx-color-muted-foreground`   | `text-muted-foreground`   | yes    |
| `chart`     | `--mx-chart-1` … `--mx-chart-5` | `bg-chart-1`              | yes    |
| `map`       | `--mx-map-water`                | (MapLibre style, [map.md](map.md)) | yes |
| `elevation` | `--mx-elevation-1` … `-3`       | `shadow-xs/sm`, `-md`, `-lg` | yes |
| `space`     | `--mx-space-inset`              | `p-4` (unit), `p-(--mx-space-inset)` | no |
| `radius`    | `--mx-radius-lg`                | `rounded-lg`              | no     |
| `font`      | `--mx-font-sans`                | `font-sans`               | no     |
| `text`, `leading` | `--mx-text-body`, `--mx-leading-body` | `text-body`   | no     |
| `weight`    | `--mx-weight-medium`            | `font-medium`             | no     |

Colour roles follow shadcn/ui (`background`, `foreground`, `primary`,
`muted`, `accent`, `destructive`, `border`, `input`, `ring`, … each with its
`-foreground` pair) plus MapX roles: `link`, `brand` (MapX blue, `#11b0f8`,
never a text colour on light surfaces), and `highlight` (selected feature:
magenta on light, yellow on dark, as in legacy MapX).
Buttons with a filled background (`primary`, `secondary`, `destructive`) also
have opaque `-hover` and `-active` fills, so the label keeps its contrast in
every state; never use an alpha blend such as `bg-primary/90` for this.

For components that read shadcn variables directly (`var(--primary)`,
`var(--radius)`, `var(--chart-1)`), `tokens.css` also declares those names as
aliases of the `--mx-*` variables.

Colours are opaque `#rrggbb`. MapLibre and ECharts take them as they are,
and the contrast check needs no colour-space conversion.
The dialog backdrop is the `scrim` token drawn at a fixed element opacity
(`bg-scrim opacity-60`), never as an alpha colour.

### Palette notes

- Light: ink `#353535` on white; primary is a darkened MapX blue
  (`#0b6fae`, 5.4:1 with white) because MapX blue itself reaches only
  2.4:1 on white.
- Dark: graphite surfaces (`#2b2b2b` page, `#383838` floating panels),
  near-white text, and MapX blue `#11b0f8` as the primary with dark text.
- Typography: Noto Sans for its script coverage (six UN languages and
  Bengali), system stack until fonts are self-hosted. One weight carries
  the UI; hierarchy comes from the size scale (`meta` 12 px, `small` 13 px,
  `body` 14 px, `title` 18 px) and the muted text colour.
- Radius 10 px (`lg`) for panels and handles, 15 px corner inset
  (`space.inset`, rounded to 1 rem), low elevation so the map stays first.

## Switching themes

The preference is `light`, `dark` or `system` (default). It is stored per
browser in `localStorage` under `mapx:theme`; blocked storage falls back to
the page lifetime. `system` follows `prefers-color-scheme` live.

Switching sets `data-theme` and `color-scheme` on `<html>`. Only CSS
variables change, so the page, React tree and map are not reloaded. Before
the app starts, `tokens.css` already follows the system preference through a
media query.

Any element can carry `data-theme="light"` or `data-theme="dark"`: the
variables are redeclared on it, so a region keeps its theme whatever the
page theme (the component gallery shows both side by side). Floating content
opened from such a region portals into it (`PortalContainerContext`,
`web/src/lib/portal.ts`). Components never use the `dark:` variant: tokens
switch on their own, and `dark:` follows `<html>` only.

A saved explicit choice is applied even earlier by a small inline script in
`web/index.html`, so a user who chose Dark on a light OS never sees a white
flash before the bundle runs. It reads the same key and values as
`controller.ts`; `boot.test.ts` runs it against the controller for every
stored value and OS preference. When a Content-Security-Policy is added,
allow this script by its hash (`script-src 'sha256-…'`), or move it to a
small external file loaded before the bundle; do not add `'unsafe-inline'`.

Outside a browser (server rendering, tests) the controller is inert, and
`useTheme` serves a fixed snapshot (`system`, light) for hydration.

Code that is not styled by CSS (map paint properties, chart options) reads
resolved token values and restyles on change:

```ts
// Outside React
const off = controller.subscribe(({ theme, tokens }) => {
  map.setPaintProperty('water', 'fill-color', tokens.map.water);
});

// In React
const { tokens } = useTheme();
useEffect(() => chart.setOption({ color: [...tokens.chart] }), [tokens]);
```

## Accessibility

`contrast.test.ts` checks every pair in `contrastPairs` for both themes
against WCAG 2.2 AA: text at 4.5:1 (1.4.3), including button labels on
their hover and active fills; focus ring, control boundaries (`input`),
primary buttons and chart series at 3:1 (1.4.11). The focus ring is checked
against every surface it can sit on (background, card, popover, muted,
secondary, accent). Link text uses `link`, validated on its own, never
`primary`. Map labels are checked against land, halo and water. `border` is
decorative and exempt; form controls carry their boundary with `input`.

Keyboard focus is a solid 2 px outline in the opaque `ring` token, offset by
2 px (`focusRing` in `web/src/lib/focus.ts`, shared by the button and the
theme switch). Outlines, unlike box-shadow rings, stay visible in
forced-colors mode. Selected states never rely on fill alone: the pressed
theme option also carries a bottom border, which forced colors keep.

## Project themes

A project theme is an override set, not a new theme: `ThemeOverride` gives
optional `color`, `map` and `chart` values per theme (`light`, `dark`); every
key not given keeps the built-in value, so spacing, radius, typography and
elevation stay uniform across projects.

1. The project stores its override (JSON, validated server-side to the
   `ThemeOverride` shape with `#rrggbb` colours).
2. Saving runs `contrastIssues(applyOverride(themes, override)[name])` for
   both themes, the same check as the unit test; any issue rejects the save
   with the failing pairs and ratios. The API repeats the check so a client
   cannot bypass it.
3. At runtime the merged themes are passed to `createThemeController(env,
   themes)`, so subscribers (map, charts) receive the project values, and
   `themeVariables(theme)` gives the CSS variables to set on `<html>` for the
   interface.

## Components

The base components follow shadcn/ui (new-york), built on `radix-ui`,
adapted to the tokens. Icons come from `lucide-react`.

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
detector. A missing colour becomes a token in `tokens.ts` (with its contrast
pairs when it carries text), never a literal.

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

**Toasts.** Mount `<Toaster />` once (the app does); call
`toast({ title, description?, variant?, action?, duration? })` from
anywhere; `dismissToast(id?)` closes one or all.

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

The map shell (`web/src/shell/`, route `/`) keeps the map first: the MapLibre
map fills the page (`<main>`), everything else floats over it at
`space.inset` from the edges, on `card` surfaces with `elevation` 2 (`shadow-md`),
so the theme switch recolours the shell through tokens alone. Map details:
[map.md](map.md).

| Region        | Component                    | Content                                               |
| ------------- | ---------------------------- | ----------------------------------------------------- |
| Menu bar      | `shell/MenuBar.tsx` (`<header>`) | brand (h1), sheet toggles (narrow), language, theme |
| Left panel    | `shell/SidePanel.tsx` + Panel | "Project's views": views list ([views.md](views.md)) |
| Right panel   | `shell/SidePanel.tsx` + Panel | "Toolbox" (tools and details)                        |
| Toolbox frame | `shell/Toolbox.tsx` (region "Controls panel") | zoom in/out, reset north, fullscreen; tooltips |

**Wide screens (> 640 px).** Side panels dock left and right under the menu
bar; the controls column sits at the end edge. Each panel folds from its
title (Panel collapse) and is resized by a Splitter on its map side, or
by the narrower / wider buttons in its header (64 px per click, no
dragging needed) (240 px to 560 px, and at most 36 % of the viewport so both panels, the
toolbox and some map stay visible). Panels never push the map: it keeps the
full page, so no `map.resize()` is needed (MapLibre tracks its container).

**Narrow screens (≤ 640 px, `NARROW_QUERY`).** The side panels become sheets
under the menu bar, full width, one open at a time, opened by the toggles in
the menu bar (`aria-expanded`, `aria-controls`); the close button or Escape
closes a sheet and returns focus to its toggle; an opened sheet takes focus,
so Enter then Escape on a toggle round-trips. Theme and language move into
a settings popover. Every target is at least 24 × 24 px, and nothing scrolls
horizontally at 400 px.

**Persistence.** Panel sizes and collapsed state are stored per browser under
`mapx:layout` (`{ version: 1, left: { size, collapsed }, right: … }`,
`web/src/shell/layout.ts`): validated on read (wrong version, type or shape
gives the default), sizes clamped, storage failures ignored. Open sheets are
not persisted.

**Checks.** `web/src/shell/Shell.test.tsx` (behaviour and axe, both widths)
and `web/e2e/shell.spec.ts`: 400 × 800 and 1440 × 900 full-page screenshots
attached to the report (no committed baselines), no horizontal overflow, the
canvas filling the viewport, 24 px targets, keyboard resize and collapse
persisted across reload, sheets, URL hash, the theme switch without reload,
and axe (WCAG A/AA, contrast included) in light and dark.

