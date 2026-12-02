// SPDX-License-Identifier: GPL-3.0-or-later
// The style of a hosted raster being edited (views/RasterStyleWindow.tsx):
// numbers kept as typed, checked before they reach the map or the API
// (view_edit/raster_style.rs refuses the same).
import type { CogStyle } from './cog-style';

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
}

export type CogIssue = 'number' | 'order' | 'log';
export type CogIssues = Partial<Record<'min' | 'max' | 'nodata', CogIssue>>;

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

/** A number as typed: 10 significant digits (no float noise such as 7.399000000000001). */
export const numberText = (n: number | null): string =>
  n === null ? '' : String(Number(n.toPrecision(10)));

export const cogDraftOf = (style: CogStyle): CogDraft => ({
  style,
  min: numberText(style.min),
  max: numberText(style.max),
  nodata: numberText(style.nodata),
});

const number = (s: string): number | null => {
  const t = s.trim();
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};

export function validateCogDraft(d: CogDraft): CogIssues {
  if (d.style.mode === 'rgb') return {};
  const issues: CogIssues = {};
  const min = number(d.min);
  const max = number(d.max);
  if (min === null) issues.min = 'number';
  if (max === null) issues.max = 'number';
  if (min !== null && max !== null && !(max > min)) issues.max = 'order';
  if (d.style.log && min !== null && min <= 0) issues.min = 'log';
  if (d.nodata.trim() !== '' && number(d.nodata) === null) issues.nodata = 'number';
  return issues;
}

/** The style of a draft; numbers that do not read keep the last valid ones. */
export function cogStyleOf(d: CogDraft): CogStyle {
  return {
    ...d.style,
    min: number(d.min) ?? d.style.min,
    max: number(d.max) ?? d.style.max,
    nodata: number(d.nodata),
  };
}
