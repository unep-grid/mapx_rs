// SPDX-License-Identifier: MIT
// Ported from mapx-style (https://github.com/unep-grid/mapx-style), Copyright (c) 2026 UNEP/GRID-Geneva; see ./NOTICE.md.
/**
 * The eight built-in MapX themes: four palettes (classic, color, tree,
 * water) × light / dark. Each theme carries the interface colours
 * (`mx_ui_*`) and the map colours (`mx_map_*`); the JSON files are the only
 * place those values are written.
 */
import { isColor } from './color';
import classic_dark from './themes/classic_dark.json' with { type: 'json' };
import classic_light from './themes/classic_light.json' with { type: 'json' };
import color_dark from './themes/color_dark.json' with { type: 'json' };
import color_light from './themes/color_light.json' with { type: 'json' };
import tree_dark from './themes/tree_dark.json' with { type: 'json' };
import tree_light from './themes/tree_light.json' with { type: 'json' };
import water_dark from './themes/water_dark.json' with { type: 'json' };
import water_light from './themes/water_light.json' with { type: 'json' };

export const THEME_IDS = [
  'classic_light',
  'classic_dark',
  'color_light',
  'color_dark',
  'tree_light',
  'tree_dark',
  'water_light',
  'water_dark',
] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export const DEFAULT_THEME_ID: ThemeId = 'color_light';

export type Visibility = 'visible' | 'none';

export interface ColorEntry {
  visibility: Visibility;
  color: string;
  /** Font for text entries: a CSS family (UI) or a map font stack name. */
  font?: string;
  /** Overrides the colour's own alpha when set. */
  alpha?: number;
}

/** Every colour key of a theme (55), taken from the reference theme. */
export type ColorKey = keyof (typeof color_light)['colors'];
export type ThemeColors = Record<ColorKey, ColorEntry>;
export type UiColorKey = Extract<ColorKey, `mx_ui_${string}`>;

export interface ThemeFlags {
  dark: boolean;
  /** Emphasis on vegetation. */
  tree: boolean;
  /** Emphasis on water. */
  water: boolean;
}

export interface Theme extends ThemeFlags {
  id: ThemeId;
  label: Partial<Record<string, string>>;
  description: Partial<Record<string, string>>;
  colors: ThemeColors;
}

const RAW: Record<ThemeId, unknown> = {
  classic_light,
  classic_dark,
  color_light,
  color_dark,
  tree_light,
  tree_dark,
  water_light,
  water_dark,
};

export const isThemeId = (value: unknown): value is ThemeId =>
  typeof value === 'string' && (THEME_IDS as readonly string[]).includes(value);

const COLOR_KEYS = Object.keys(color_light.colors) as ColorKey[];

function isEntry(value: unknown): value is ColorEntry {
  if (!value || typeof value !== 'object') return false;
  const e = value as Record<string, unknown>;
  return (
    (e.visibility === 'visible' || e.visibility === 'none') &&
    isColor(e.color) &&
    (e.font === undefined || typeof e.font === 'string') &&
    (e.alpha === undefined || (typeof e.alpha === 'number' && e.alpha >= 0 && e.alpha <= 1))
  );
}

/** True when `colors` has every key with a visibility and a parseable colour. */
export function validateThemeColors(colors: unknown): colors is ThemeColors {
  if (!colors || typeof colors !== 'object') return false;
  const c = colors as Record<string, unknown>;
  return COLOR_KEYS.every((k) => isEntry(c[k]));
}

function toTheme(id: ThemeId, raw: unknown): Theme {
  const t = raw as Record<string, unknown>;
  if (t.id !== id || !validateThemeColors(t.colors))
    throw new Error(`mapx-style: invalid built-in theme ${id}`);
  return deepFreeze({
    id,
    label: (t.label ?? {}) as Theme['label'],
    description: (t.description ?? {}) as Theme['description'],
    dark: t.dark === true,
    tree: t.tree === true,
    water: t.water === true,
    colors: structuredClone(t.colors),
  });
}

const BUILT_IN: ReadonlyMap<ThemeId, Theme> = new Map(
  THEME_IDS.map((id) => [id, toTheme(id, RAW[id])]),
);

/** A built-in theme (frozen; never mutate). */
export function getTheme(id: ThemeId): Theme {
  const theme = BUILT_IN.get(id);
  if (!theme) throw new Error(`mapx-style: unknown theme ${String(id)}`);
  return theme;
}

export const listThemes = (): readonly Theme[] => THEME_IDS.map(getTheme);

/** `"<dark><tree><water>"` as 0/1 digits, e.g. "011" for color_light. */
export const themeSignature = ({ dark, tree, water }: ThemeFlags): string =>
  `${Number(dark)}${Number(tree)}${Number(water)}`;

/** The built-in theme with these flags (the map control toggles, board 06). */
export function themeIdFor(flags: ThemeFlags): ThemeId {
  const sig = themeSignature(flags);
  const found = THEME_IDS.find((id) => themeSignature(getTheme(id)) === sig);
  if (!found) throw new Error(`mapx-style: no theme for flags ${sig}`);
  return found;
}

/** The theme reached by flipping one flag of `id`. */
export function toggleTheme(id: ThemeId, flag: keyof ThemeFlags): ThemeId {
  const t = getTheme(id);
  return themeIdFor({ dark: t.dark, tree: t.tree, water: t.water, [flag]: !t[flag] });
}

/** For embedding (SDK, static maps): the theme with the country mask hidden. */
export function themeForIntegration(id: ThemeId): Theme {
  const t = structuredClone(getTheme(id)) as Theme;
  t.colors.mx_map_mask = { ...t.colors.mx_map_mask, visibility: 'none' };
  return t;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}
