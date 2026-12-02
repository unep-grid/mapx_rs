// SPDX-License-Identifier: GPL-3.0-or-later
// Colour palettes of the auto style and the colour picker: the ColorBrewer
// schemes legacy offered (chroma-js `brewer`), plus Viridis, from
// d3-scale-chromatic (ISC; ColorBrewer schemes Apache 2.0). Map data
// colours, not interface colours.
import * as d3 from 'd3-scale-chromatic';

export type PaletteKind = 'sequential' | 'diverging' | 'qualitative';

export interface Palette {
  id: string;
  kind: PaletteKind;
  /** `n` colours (`#rrggbb`), light to dark for ramps; qualitative ones repeat past their size. */
  colors: (n: number) => string[];
}

const toHex = (css: string): string => {
  if (css.startsWith('#')) return css.toLowerCase();
  const parts = /rgb\((\d+),\s*(\d+),\s*(\d+)\)/.exec(css);
  if (!parts) return '#000000';
  return `#${parts
    .slice(1, 4)
    .map((c) => Number(c).toString(16).padStart(2, '0'))
    .join('')}`;
};

const ramp =
  (interpolate: (t: number) => string) =>
  (n: number): string[] => {
    const count = Math.max(1, Math.floor(n));
    if (count === 1) return [toHex(interpolate(0.6))];
    // Legacy ramps start a little above white: from 0.1 to 1.
    return Array.from({ length: count }, (_, i) =>
      toHex(interpolate(0.1 + (0.9 * i) / (count - 1))),
    );
  };

const full =
  (interpolate: (t: number) => string) =>
  (n: number): string[] => {
    const count = Math.max(1, Math.floor(n));
    if (count === 1) return [toHex(interpolate(0.5))];
    return Array.from({ length: count }, (_, i) => toHex(interpolate(i / (count - 1))));
  };

const cycle =
  (scheme: readonly string[]) =>
  (n: number): string[] =>
    Array.from({ length: Math.max(1, Math.floor(n)) }, (_, i) =>
      toHex(scheme[i % scheme.length] ?? '#000000'),
    );

/** In legacy order: sequential, diverging, then qualitative. */
export const PALETTES: readonly Palette[] = [
  { id: 'PuRd', kind: 'sequential', colors: ramp(d3.interpolatePuRd) },
  { id: 'OrRd', kind: 'sequential', colors: ramp(d3.interpolateOrRd) },
  { id: 'PuBu', kind: 'sequential', colors: ramp(d3.interpolatePuBu) },
  { id: 'BuPu', kind: 'sequential', colors: ramp(d3.interpolateBuPu) },
  { id: 'Oranges', kind: 'sequential', colors: ramp(d3.interpolateOranges) },
  { id: 'BuGn', kind: 'sequential', colors: ramp(d3.interpolateBuGn) },
  { id: 'YlOrBr', kind: 'sequential', colors: ramp(d3.interpolateYlOrBr) },
  { id: 'YlGn', kind: 'sequential', colors: ramp(d3.interpolateYlGn) },
  { id: 'Reds', kind: 'sequential', colors: ramp(d3.interpolateReds) },
  { id: 'RdPu', kind: 'sequential', colors: ramp(d3.interpolateRdPu) },
  { id: 'Greens', kind: 'sequential', colors: ramp(d3.interpolateGreens) },
  { id: 'YlGnBu', kind: 'sequential', colors: ramp(d3.interpolateYlGnBu) },
  { id: 'Purples', kind: 'sequential', colors: ramp(d3.interpolatePurples) },
  { id: 'GnBu', kind: 'sequential', colors: ramp(d3.interpolateGnBu) },
  { id: 'Greys', kind: 'sequential', colors: ramp(d3.interpolateGreys) },
  { id: 'YlOrRd', kind: 'sequential', colors: ramp(d3.interpolateYlOrRd) },
  { id: 'Blues', kind: 'sequential', colors: ramp(d3.interpolateBlues) },
  { id: 'PuBuGn', kind: 'sequential', colors: ramp(d3.interpolatePuBuGn) },
  { id: 'Viridis', kind: 'sequential', colors: full(d3.interpolateViridis) },
  { id: 'Spectral', kind: 'diverging', colors: full(d3.interpolateSpectral) },
  { id: 'RdYlGn', kind: 'diverging', colors: full(d3.interpolateRdYlGn) },
  { id: 'RdBu', kind: 'diverging', colors: full(d3.interpolateRdBu) },
  { id: 'PiYG', kind: 'diverging', colors: full(d3.interpolatePiYG) },
  { id: 'PRGn', kind: 'diverging', colors: full(d3.interpolatePRGn) },
  { id: 'RdYlBu', kind: 'diverging', colors: full(d3.interpolateRdYlBu) },
  { id: 'BrBG', kind: 'diverging', colors: full(d3.interpolateBrBG) },
  { id: 'RdGy', kind: 'diverging', colors: full(d3.interpolateRdGy) },
  { id: 'PuOr', kind: 'diverging', colors: full(d3.interpolatePuOr) },
  { id: 'Set2', kind: 'qualitative', colors: cycle(d3.schemeSet2) },
  { id: 'Accent', kind: 'qualitative', colors: cycle(d3.schemeAccent) },
  { id: 'Set1', kind: 'qualitative', colors: cycle(d3.schemeSet1) },
  { id: 'Set3', kind: 'qualitative', colors: cycle(d3.schemeSet3) },
  { id: 'Dark2', kind: 'qualitative', colors: cycle(d3.schemeDark2) },
  { id: 'Paired', kind: 'qualitative', colors: cycle(d3.schemePaired) },
  { id: 'Pastel2', kind: 'qualitative', colors: cycle(d3.schemePastel2) },
  { id: 'Pastel1', kind: 'qualitative', colors: cycle(d3.schemePastel1) },
];

/** Legacy default (`purd`). */
export const DEFAULT_PALETTE = 'PuRd';

export const paletteById = (id: string): Palette =>
  PALETTES.find((p) => p.id.toLowerCase() === id.toLowerCase()) ?? (PALETTES[0] as Palette);

/** `n` colours of a palette, reversed on demand. */
export function paletteColors(id: string, n: number, reverse = false): string[] {
  const colors = paletteById(id).colors(n);
  return reverse ? colors.reverse() : colors;
}

/** Swatches of the colour picker: rows of nine (a qualitative set, its pastel, then ramps). */
export const SWATCH_ROWS: readonly (readonly string[])[] = [
  cycle(d3.schemeSet1)(9),
  cycle(d3.schemePastel1)(9),
  full(d3.interpolateGreys)(9),
  ramp(d3.interpolateBlues)(9),
  ramp(d3.interpolateGreens)(9),
  ramp(d3.interpolateOrRd)(9),
  ramp(d3.interpolatePuRd)(9),
];
