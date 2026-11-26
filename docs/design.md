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
| `map`       | `--mx-map-water`                | (MapLibre style, TASK-13) | yes    |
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

Colours are opaque `#rrggbb`. MapLibre and ECharts take them as they are,
and the contrast check needs no colour-space conversion.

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
against WCAG 2.2 AA: text at 4.5:1 (1.4.3), focus ring, control boundaries
(`input`), primary buttons and chart series at 3:1 (1.4.11). Map labels are
checked against land, halo and water. `border` is decorative and exempt;
form controls carry their boundary with `input`.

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
