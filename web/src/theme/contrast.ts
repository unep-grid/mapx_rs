// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * WCAG 2.2 contrast checks for theme tokens (success criteria 1.4.3 text,
 * AA 4.5:1, and 1.4.11 non-text, 3:1). Built-in themes and project
 * overrides go through the same `contrastIssues` check.
 */
import type { MapColors, ThemeTokens, UiColors } from './tokens';

/** Parse an opaque `#rrggbb` colour into 0–255 channels. */
export function parseHex(hex: string): [number, number, number] {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`expected an opaque #rrggbb colour, got ${JSON.stringify(hex)}`);
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const linear = (channel: number): number => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** WCAG relative luminance of an sRGB colour, 0 (black) to 1 (white). */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** WCAG contrast ratio between two colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** A token reference: `color.<role>`, `map.<role>` or `chart.<1-5>`. */
export type TokenRef = `color.${keyof UiColors & string}` | `map.${keyof MapColors & string}` | `chart.${1 | 2 | 3 | 4 | 5}`;

export interface ContrastPair {
  fg: TokenRef;
  bg: TokenRef;
  /** 4.5 for text, 3 for focus rings, control boundaries and graphics. */
  min: 4.5 | 3;
}

const TEXT = 4.5;
const UI = 3;

const text = (fg: TokenRef, ...bgs: TokenRef[]): ContrastPair[] => bgs.map((bg) => ({ fg, bg, min: TEXT }));
const ui = (fg: TokenRef, ...bgs: TokenRef[]): ContrastPair[] => bgs.map((bg) => ({ fg, bg, min: UI }));

const surfaces: TokenRef[] = ['color.background', 'color.card', 'color.popover'];

/** Every foreground/background pairing the interface relies on. */
export const contrastPairs: readonly ContrastPair[] = [
  ...text('color.foreground', ...surfaces, 'color.muted', 'color.secondary', 'color.accent'),
  ...text('color.cardForeground', 'color.card'),
  ...text('color.popoverForeground', 'color.popover'),
  ...text('color.mutedForeground', ...surfaces, 'color.muted'),
  ...text('color.primaryForeground', 'color.primary', 'color.primaryHover', 'color.primaryActive'),
  ...text('color.secondaryForeground', 'color.secondary', 'color.secondaryHover', 'color.secondaryActive'),
  ...text('color.accentForeground', 'color.accent'),
  ...text('color.destructiveForeground', 'color.destructive', 'color.destructiveHover', 'color.destructiveActive'),
  ...text('color.destructive', ...surfaces),
  ...text('color.link', ...surfaces, 'color.muted'),
  ...ui('color.primary', ...surfaces),
  ...ui('color.input', ...surfaces),
  // Focus outline sits outside the control (offset), on any surface.
  ...ui('color.ring', ...surfaces, 'color.muted', 'color.secondary', 'color.accent'),
  ...([1, 2, 3, 4, 5] as const).flatMap((i) => ui(`chart.${i}`, 'color.background', 'color.card')),
  ...text('map.label', 'map.land', 'map.labelHalo'),
  ...text('map.waterLabel', 'map.water'),
  ...ui('map.boundary', 'map.land'),
];

/** Read the colour a token reference points to. */
export function resolveToken(theme: ThemeTokens, ref: TokenRef): string {
  const [group, key] = ref.split('.') as [string, string];
  if (group === 'chart') return theme.chart[Number(key) - 1] ?? '';
  const record: Record<string, string> = group === 'map' ? { ...theme.map } : { ...theme.color };
  return record[key] ?? '';
}

export interface ContrastIssue extends ContrastPair {
  /** Measured ratio; 0 when a colour is malformed. */
  ratio: number;
}

/** Pairs of `theme` below their WCAG 2.2 AA minimum; empty when compliant. */
export function contrastIssues(theme: ThemeTokens, pairs: readonly ContrastPair[] = contrastPairs): ContrastIssue[] {
  const issues: ContrastIssue[] = [];
  for (const pair of pairs) {
    let ratio: number;
    try {
      ratio = contrastRatio(resolveToken(theme, pair.fg), resolveToken(theme, pair.bg));
    } catch {
      ratio = 0;
    }
    if (ratio < pair.min) issues.push({ ...pair, ratio: Math.round(ratio * 100) / 100 });
  }
  return issues;
}
