// SPDX-License-Identifier: MIT
// Ported from mapx-style (https://github.com/unep-grid/mapx-style), Copyright (c) 2026 UNEP/GRID-Geneva; see ./NOTICE.md.
/**
 * Interface colours of a theme as CSS custom properties (`--mx_ui_*`).
 * A hidden entry resolves to its colour with alpha 0; an explicit `alpha`
 * overrides the colour's own.
 */
import { formatColor, parseColor } from './color';
import type { ColorEntry, ThemeColors, UiColorKey } from './themes';

/** The interface keys, in the order of the theme manager. */
export const UI_KEYS = [
  'mx_ui_text',
  'mx_ui_text_faded',
  'mx_ui_hidden',
  'mx_ui_border',
  'mx_ui_background',
  'mx_ui_background_faded',
  'mx_ui_background_contrast',
  'mx_ui_background_accent',
  'mx_ui_background_transparent',
  'mx_ui_shadow',
  'mx_ui_link',
  'mx_ui_input_accent',
  'mx_ui_highlighter',
] as const satisfies readonly UiColorKey[];

export type UiVariable = `--${(typeof UI_KEYS)[number]}` | '--mx_ui_font_text';
export type UiVariables = Record<UiVariable, string>;

/** Fallback stack after the theme's family: system fonts with wide script coverage. */
const FONT_FALLBACK = 'system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif';

/** Noto Sans covers Latin, Cyrillic and Greek; its sister families the other UN scripts and Bengali (as upstream). */
const SCRIPT_FAMILIES: Readonly<Record<string, readonly string[]>> = {
  'Noto Sans': [
    'Noto Sans',
    'Noto Sans Arabic',
    'Noto Sans Armenian',
    'Noto Sans Bengali',
    'Noto Sans SC',
  ],
};

export function entryColor(entry: ColorEntry): string {
  const c = parseColor(entry.color);
  if (!c) return 'transparent';
  const alpha = entry.visibility !== 'visible' ? 0 : (entry.alpha ?? c.a);
  return formatColor({ ...c, a: alpha });
}

export function uiVariables(colors: ThemeColors): UiVariables {
  const vars = {} as UiVariables;
  for (const key of UI_KEYS) vars[`--${key}`] = entryColor(colors[key]);
  const family = colors.mx_ui_text.font;
  const families = family ? (SCRIPT_FAMILIES[family] ?? [family]) : [];
  vars['--mx_ui_font_text'] = [...families.map((f) => `"${f}"`), FONT_FALLBACK].join(', ');
  return vars;
}

/** Writes the variables on `el` (the document root, or a scoped region). */
export function applyUiVariables(el: HTMLElement, colors: ThemeColors): void {
  for (const [name, value] of Object.entries(uiVariables(colors)))
    el.style.setProperty(name, value);
}
