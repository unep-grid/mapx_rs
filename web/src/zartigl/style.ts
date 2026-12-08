// SPDX-License-Identifier: GPL-3.0-or-later
// The style of a 4D cube view as its style window edits it: an override of
// the layer's own style (only the keys set are saved), read over the style
// drawn so every field shows a value.
import type { ZartiglUpdate } from '@fxi/zartigl';

import type { ZartiglStyle } from './runtime';

/** The override saved with the view (`data.zartigl.style`). */
export type StyleOverride = NonNullable<ZartiglUpdate['style']>;
export type RenderMode = ZartiglStyle['renderMode'];
export type AlphaFadeCurve = ZartiglStyle['raster']['alphaFadeCurve'];
export type BackdropStyle = ZartiglStyle['particles']['backdrop'];
export type BackdropSource = BackdropStyle['source'];
export type ParticleGrade = ZartiglStyle['particles']['grade'];
type Raster = NonNullable<StyleOverride['raster']>;
type Particles = NonNullable<StyleOverride['particles']>;

export const RENDER_MODES: readonly RenderMode[] = ['particles', 'raster', 'raster+particles'];
export const ALPHA_FADE_CURVES: readonly AlphaFadeCurve[] = ['linear', 'log', 'exp'];
export const BACKDROP_SOURCES: readonly BackdropSource[] = ['color', 'field'];

/** The override with some raster keys set. */
export const withRaster = (s: StyleOverride, patch: Raster): StyleOverride => ({
  ...s,
  raster: { ...s.raster, ...patch },
});

/** The override with some particle keys set. */
export const withParticles = (s: StyleOverride, patch: Particles): StyleOverride => ({
  ...s,
  particles: { ...s.particles, ...patch },
});

/** Backdrop is replaced as a whole by the engine: merge the patch over the current backdrop. */
export const withBackdrop = (
  s: StyleOverride,
  current: BackdropStyle,
  patch: Partial<BackdropStyle>,
): StyleOverride => withParticles(s, { backdrop: { ...current, ...patch } });

/** Vibrant particle grade: a tuned grade object shows as on. */
export const isVibrantGrade = (grade: ParticleGrade): boolean => grade !== 'off';

/** Toggle particle colour grade between vibrant and off. */
export const withGrade = (s: StyleOverride, vibrant: boolean): StyleOverride =>
  withParticles(s, { grade: vibrant ? 'vibrant' : 'off' });

/** What the fields show: the override over the style drawn. */
export function shownStyle(over: StyleOverride, drawn: ZartiglStyle): ZartiglStyle {
  return {
    ...drawn,
    ...(over.palette !== undefined ? { palette: over.palette } : {}),
    ...(over.reversePalette !== undefined ? { reversePalette: over.reversePalette } : {}),
    ...(over.renderMode !== undefined ? { renderMode: over.renderMode } : {}),
    raster: { ...drawn.raster, ...over.raster },
    particles: {
      ...drawn.particles,
      ...over.particles,
      backdrop: { ...drawn.particles.backdrop, ...over.particles?.backdrop },
    },
  };
}

export const drawsRaster = (mode: RenderMode) => mode !== 'particles';
export const drawsParticles = (mode: RenderMode) => mode !== 'raster';

export type RangeIssue = 'number' | 'order';

/** A colour range typed as text: the pair, or what is wrong with each end. */
export function readRange(
  min: string,
  max: string,
): { range: [number, number] } | { min?: RangeIssue; max?: RangeIssue } {
  const lo = Number(min.trim().replace(',', '.'));
  const hi = Number(max.trim().replace(',', '.'));
  const badLo = min.trim() === '' || !Number.isFinite(lo);
  const badHi = max.trim() === '' || !Number.isFinite(hi);
  if (badLo || badHi)
    return { ...(badLo ? { min: 'number' } : {}), ...(badHi ? { max: 'number' } : {}) };
  if (hi <= lo) return { max: 'order' };
  return { range: [lo, hi] };
}

/** The same override, key order aside (dirty check). */
export function sameStyle(a: StyleOverride, b: StyleOverride): boolean {
  const norm = (v: unknown): unknown =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v)
            .filter(([, x]) => x !== undefined)
            .sort(([x], [y]) => x.localeCompare(y))
            .map(([k, x]) => [k, norm(x)]),
        )
      : v;
  return JSON.stringify(norm(a)) === JSON.stringify(norm(b));
}
