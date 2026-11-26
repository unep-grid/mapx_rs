// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * Design tokens: the single source of truth for colour, spacing, radius,
 * typography and elevation. `tokens.css` is generated from this module
 * (`npm run tokens -w web`) and a unit test fails when it drifts.
 *
 * Colours are opaque sRGB hex (`#rrggbb`) so the same values feed CSS,
 * MapLibre paint properties and ECharts options without conversion.
 * See docs/design.md.
 */

/** Opaque sRGB colour, `#rrggbb`. */
export type Hex = `#${string}`;

export const themeNames = ['light', 'dark'] as const;
export type ThemeName = (typeof themeNames)[number];

/** Interface colour roles (shadcn/ui semantic names plus MapX roles). */
export interface UiColors {
  background: Hex;
  foreground: Hex;
  card: Hex;
  cardForeground: Hex;
  popover: Hex;
  popoverForeground: Hex;
  primary: Hex;
  primaryForeground: Hex;
  /** Opaque hover / pressed fills, so labels keep their contrast. */
  primaryHover: Hex;
  primaryActive: Hex;
  secondary: Hex;
  secondaryForeground: Hex;
  secondaryHover: Hex;
  secondaryActive: Hex;
  muted: Hex;
  mutedForeground: Hex;
  accent: Hex;
  accentForeground: Hex;
  destructive: Hex;
  destructiveForeground: Hex;
  destructiveHover: Hex;
  destructiveActive: Hex;
  /** Decorative separators; not required to meet 3:1. */
  border: Hex;
  /** Boundary of form controls (WCAG 1.4.11, 3:1). */
  input: Hex;
  /** Focus indicator (WCAG 1.4.11, 3:1). */
  ring: Hex;
  link: Hex;
  /** MapX blue, brand mark and large accents; not a text colour. */
  brand: Hex;
  /** Selected feature / UI highlight. */
  highlight: Hex;
  /**
   * Backdrop behind modal dialogs, drawn with a fixed element opacity
   * (`bg-scrim opacity-60`), never as an alpha colour; carries no text.
   */
  scrim: Hex;
}

/** Basemap colours, bound to the MapLibre style (TASK-13). */
export interface MapColors {
  land: Hex;
  water: Hex;
  vegetation: Hex;
  building: Hex;
  road: Hex;
  roadCasing: Hex;
  boundary: Hex;
  label: Hex;
  labelHalo: Hex;
  waterLabel: Hex;
  highlight: Hex;
}

/** Categorical chart series colours, in order. */
export type ChartColors = readonly [Hex, Hex, Hex, Hex, Hex];

/** Box shadows from low (floating controls) to high (dialogs). */
export interface Elevation {
  1: string;
  2: string;
  3: string;
}

/** Everything that changes with the theme. */
export interface ThemeTokens {
  color: UiColors;
  chart: ChartColors;
  map: MapColors;
  elevation: Elevation;
}

/** Theme-independent tokens. */
export const baseTokens = {
  space: {
    /** Tailwind spacing unit: `p-4` = 4 × unit. */
    unit: '0.25rem',
    /** Gap between related controls. */
    gap: '0.3125rem',
    /** Padding inside panels and cards. */
    gutter: '0.625rem',
    /** Distance of floating panels from the map edges. */
    inset: '1rem',
  },
  radius: {
    sm: '0.25rem',
    md: '0.375rem',
    lg: '0.625rem',
    xl: '0.875rem',
    full: '9999px',
  },
  font: {
    // Noto Sans covers the six UN languages and Bengali; self-hosting comes
    // with the map fonts. Until then the system stack takes over.
    sans: '"Noto Sans", system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif',
    mono: '"Noto Sans Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace',
  },
  /** Size scale: hierarchy comes from size and colour, not weight. */
  text: {
    meta: '0.75rem',
    small: '0.8125rem',
    body: '0.875rem',
    title: '1.125rem',
  },
  leading: {
    meta: '1.4',
    small: '1.4',
    body: '1.45',
    title: '1.4',
  },
  weight: {
    regular: '400',
    medium: '500',
    semibold: '600',
  },
} as const;

export type BaseTokens = typeof baseTokens;

const light: ThemeTokens = {
  color: {
    background: '#ffffff',
    foreground: '#353535',
    card: '#ffffff',
    cardForeground: '#353535',
    popover: '#ffffff',
    popoverForeground: '#353535',
    primary: '#0b6fae',
    primaryForeground: '#ffffff',
    primaryHover: '#095e94',
    primaryActive: '#084f7c',
    secondary: '#f2f2f2',
    secondaryForeground: '#353535',
    secondaryHover: '#e6e6e6',
    secondaryActive: '#dbdbdb',
    muted: '#f5f5f5',
    mutedForeground: '#5c5c5c',
    accent: '#ebebeb',
    accentForeground: '#353535',
    destructive: '#b42318',
    destructiveForeground: '#ffffff',
    destructiveHover: '#9a1e14',
    destructiveActive: '#821910',
    border: '#e3e3e3',
    input: '#858585',
    ring: '#0b6fae',
    link: '#0b6fae',
    brand: '#11b0f8',
    highlight: '#ff00ff',
    scrim: '#1a1a1a',
  },
  chart: ['#0b6fae', '#c2410c', '#15803d', '#a21caf', '#8a6100'],
  map: {
    land: '#f4f2ee',
    water: '#b9cde0',
    vegetation: '#d5e8cf',
    building: '#d6d6d6',
    road: '#ffffff',
    roadCasing: '#c8c8c8',
    boundary: '#8c8c8c',
    label: '#353535',
    labelHalo: '#ffffff',
    waterLabel: '#2f4b66',
    highlight: '#ff00ff',
  },
  elevation: {
    1: '0 1px 2px 0 rgb(61 61 61 / 0.09)',
    2: '0 2px 8px 0 rgb(61 61 61 / 0.12)',
    3: '0 8px 24px 0 rgb(61 61 61 / 0.16)',
  },
};

const dark: ThemeTokens = {
  color: {
    background: '#2b2b2b',
    foreground: '#f5f5f5',
    card: '#383838',
    cardForeground: '#f5f5f5',
    popover: '#383838',
    popoverForeground: '#f5f5f5',
    primary: '#11b0f8',
    primaryForeground: '#1a1a1a',
    primaryHover: '#3dbff9',
    primaryActive: '#6ccffb',
    secondary: '#404040',
    secondaryForeground: '#f5f5f5',
    secondaryHover: '#4a4a4a',
    secondaryActive: '#545454',
    muted: '#333333',
    mutedForeground: '#b8b8b8',
    accent: '#454545',
    accentForeground: '#f5f5f5',
    destructive: '#ff7a70',
    destructiveForeground: '#1a1a1a',
    destructiveHover: '#ff8f87',
    destructiveActive: '#ffa39c',
    border: '#4a4a4a',
    input: '#8f8f8f',
    ring: '#4fc3f7',
    link: '#4fc3f7',
    brand: '#11b0f8',
    highlight: '#ffff00',
    scrim: '#000000',
  },
  chart: ['#4fc3f7', '#fb923c', '#4ade80', '#e879f9', '#facc15'],
  map: {
    land: '#262626',
    water: '#2f4a63',
    vegetation: '#2c3a2c',
    building: '#3d3d3d',
    road: '#4a4a4a',
    roadCasing: '#1f1f1f',
    boundary: '#8a8a8a',
    label: '#e6e6e6',
    labelHalo: '#1a1a1a',
    waterLabel: '#b5d3f0',
    highlight: '#ffff00',
  },
  elevation: {
    1: '0 1px 2px 0 rgb(0 0 0 / 0.3)',
    2: '0 2px 8px 0 rgb(0 0 0 / 0.35)',
    3: '0 8px 24px 0 rgb(0 0 0 / 0.45)',
  },
};

export type Themes = Readonly<Record<ThemeName, ThemeTokens>>;

/** The built-in themes. */
export const themes: Themes = { light, dark };

/**
 * A project theme: a partial override of the colour roles, per theme.
 * Resolve it with `applyOverride` and validate it with `contrastIssues`.
 */
export interface ThemeOverride {
  light?: { color?: Partial<UiColors>; map?: Partial<MapColors>; chart?: ChartColors };
  dark?: { color?: Partial<UiColors>; map?: Partial<MapColors>; chart?: ChartColors };
}

/** Merge a project override over a set of themes; the input is not changed. */
export function applyOverride(base: Themes, override: ThemeOverride): Themes {
  const merge = (name: ThemeName): ThemeTokens => {
    const t = base[name];
    const o = override[name];
    if (!o) return t;
    return {
      color: { ...t.color, ...o.color },
      map: { ...t.map, ...o.map },
      chart: o.chart ?? t.chart,
      elevation: t.elevation,
    };
  };
  return { light: merge('light'), dark: merge('dark') };
}
