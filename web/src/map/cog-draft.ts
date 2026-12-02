// SPDX-License-Identifier: GPL-3.0-or-later
// The style of a hosted raster being edited (views/RasterStyleWindow.tsx):
// numbers kept as typed, checked before they reach the map or the API
// (view_edit/raster_style.rs refuses the same). Only the fields the mode
// draws are checked; the others keep their last valid values.
import { type CogStyle, drawsRamp, Z_RANGE } from './cog-style';

export interface BandStats {
  min: number;
  max: number;
  mean: number;
  std: number;
}

export interface CogDraft {
  /** The style, its numbers as last valid. */
  style: CogStyle;
  min: string;
  max: string;
  /** Empty: the file's own nodata only. */
  nodata: string;
  rgbMin: string;
  rgbMax: string;
  /** Vertical exaggeration of the relief. */
  z: string;
}

export type CogField = 'min' | 'max' | 'nodata' | 'rgbMin' | 'rgbMax' | 'z';
export type CogIssue = 'number' | 'order' | 'log' | 'positive' | 'range';
export type CogIssues = Partial<Record<CogField, CogIssue>>;

/** `stretch`: mean ± 2σ within the range (the upload default); `full`: the range. */
export function autoDomain(
  stats: BandStats | null,
  how: 'stretch' | 'full',
): [number, number] | null {
  if (!stats || !(stats.max > stats.min)) return null;
  if (how === 'full') return [stats.min, stats.max];
  const low = Math.max(stats.min, stats.mean - 2 * stats.std);
  const high = Math.min(stats.max, stats.mean + 2 * stats.std);
  return high > low ? [low, high] : [stats.min, stats.max];
}

/** One stretch for the three bands of an image: the widest of theirs. */
export function imageDomain(
  stats: readonly (BandStats | null)[],
  how: 'stretch' | 'full',
): [number, number] | null {
  const domains = stats.map((s) => autoDomain(s, how)).filter((d) => d !== null);
  if (domains.length === 0) return null;
  return [Math.min(...domains.map((d) => d[0])), Math.max(...domains.map((d) => d[1]))];
}

/** A number as typed: 10 significant digits (no float noise such as 7.399000000000001). */
export const numberText = (n: number | null): string =>
  n === null ? '' : String(Number(n.toPrecision(10)));

export const cogDraftOf = (style: CogStyle): CogDraft => ({
  style,
  min: numberText(style.min),
  max: numberText(style.max),
  nodata: numberText(style.nodata),
  rgbMin: numberText(style.rgb.min),
  rgbMax: numberText(style.rgb.max),
  z: numberText(style.hillshade.z),
});

const number = (s: string): number | null => {
  const t = s.trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

/** Two numbers in order: what is wrong with each. */
function checkDomain(
  issues: CogIssues,
  [lowKey, highKey]: readonly [CogField, CogField],
  low: string,
  high: string,
) {
  const a = number(low);
  const b = number(high);
  if (a === null) issues[lowKey] = 'number';
  if (b === null) issues[highKey] = 'number';
  if (a !== null && b !== null && !(b > a)) issues[highKey] = 'order';
}

export function validateCogDraft(d: CogDraft): CogIssues {
  const issues: CogIssues = {};
  const s = d.style;
  if (drawsRamp(s)) {
    checkDomain(issues, ['min', 'max'], d.min, d.max);
    const min = number(d.min);
    if (s.log && min !== null && min <= 0) issues.min = 'log';
  }
  if (s.mode === 'rgb') checkDomain(issues, ['rgbMin', 'rgbMax'], d.rgbMin, d.rgbMax);
  if (s.mode === 'hillshade') {
    const z = number(d.z);
    if (z === null) issues.z = 'number';
    else if (z <= 0) issues.z = 'positive';
    else if (z < Z_RANGE[0] || z > Z_RANGE[1]) issues.z = 'range';
  }
  if (d.nodata.trim() !== '' && number(d.nodata) === null) issues.nodata = 'number';
  return issues;
}

/** Two typed numbers in order, or null. */
function domainOf(low: string, high: string): [number, number] | null {
  const a = number(low);
  const b = number(high);
  return a !== null && b !== null && b > a ? [a, b] : null;
}

/**
 * The style of a draft, as the API takes it: a part's numbers only when
 * they are valid together, else its last valid ones (a domain left wrong
 * in another mode is not sent); a log scale only over a minimum above zero.
 */
export function cogStyleOf(d: CogDraft): CogStyle {
  const s = d.style;
  const [min, max] = domainOf(d.min, d.max) ?? [s.min, s.max];
  const [rgbMin, rgbMax] = domainOf(d.rgbMin, d.rgbMax) ?? [s.rgb.min, s.rgb.max];
  const z = number(d.z);
  return {
    ...s,
    min,
    max,
    log: s.log && min > 0,
    nodata: number(d.nodata),
    rgb: { ...s.rgb, min: rgbMin, max: rgbMax },
    hillshade: {
      ...s.hillshade,
      z: z !== null && z >= Z_RANGE[0] && z <= Z_RANGE[1] ? z : s.hillshade.z,
    },
  };
}
