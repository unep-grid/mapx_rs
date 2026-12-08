// SPDX-License-Identifier: GPL-3.0-or-later
import type { ZartiglStyle } from './runtime';
import {
  ALPHA_FADE_CURVES,
  BACKDROP_SOURCES,
  drawsParticles,
  drawsRaster,
  isVibrantGrade,
  readRange,
  sameStyle,
  shownStyle,
  withBackdrop,
  withGrade,
  withParticles,
  withRaster,
} from './style';

const DRAWN: ZartiglStyle = {
  palette: 'thermal',
  reversePalette: false,
  renderMode: 'raster+particles',
  particles: {
    density: 0.05,
    speed: 1,
    fade: 0.9,
    grade: 'off',
    backdrop: { enabled: false, source: 'color', color: '#000000', opacity: 0 },
    glow: 0,
    speedShade: 0,
  },
  raster: {
    opacity: 1,
    logScale: false,
    vibrance: 0,
    colorDomain: null,
    alphaFadeLow: 0,
    alphaFadeHigh: 0,
    alphaFadeCurve: 'linear',
  },
};

describe('zartigl style override', () => {
  it('shows the override over the style drawn, setting only the keys edited', () => {
    const over = withParticles(withRaster({ palette: 'ice' }, { opacity: 0.4 }), { speed: 3 });
    expect(over).toEqual({ palette: 'ice', raster: { opacity: 0.4 }, particles: { speed: 3 } });
    const shown = shownStyle(over, DRAWN);
    expect(shown.palette).toBe('ice');
    expect(shown.raster).toEqual({ ...DRAWN.raster, opacity: 0.4 });
    expect(shown.particles.speed).toBe(3);
    expect(shown.particles.density).toBe(0.05);
    expect(shown.renderMode).toBe('raster+particles');
  });

  it('says what a render mode draws', () => {
    expect([drawsRaster('particles'), drawsParticles('particles')]).toEqual([false, true]);
    expect([drawsRaster('raster'), drawsParticles('raster')]).toEqual([true, false]);
    expect([drawsRaster('raster+particles'), drawsParticles('raster+particles')]).toEqual([
      true,
      true,
    ]);
  });

  it('reads a colour range typed as text', () => {
    expect(readRange('-2', '30,5')).toEqual({ range: [-2, 30.5] });
    expect(readRange('', 'x')).toEqual({ min: 'number', max: 'number' });
    expect(readRange('5', '5')).toEqual({ max: 'order' });
  });

  it('compares overrides whatever the key order', () => {
    expect(
      sameStyle({ palette: 'a', raster: { opacity: 1 } }, { raster: { opacity: 1 }, palette: 'a' }),
    ).toBe(true);
    expect(sameStyle({ palette: 'a' }, { palette: 'a', reversePalette: undefined })).toBe(true);
    expect(sameStyle({}, { palette: 'a' })).toBe(false);
  });

  it('replaces backdrop as a whole over the current backdrop', () => {
    const base = { enabled: false, source: 'color' as const, color: '#000000', opacity: 0.5 };
    const next = withBackdrop({}, base, { enabled: true, color: '#112233' });
    expect(next).toEqual({
      particles: {
        backdrop: { enabled: true, source: 'color', color: '#112233', opacity: 0.5 },
      },
    });
    const field = withBackdrop(
      next,
      { ...base, enabled: true, color: '#112233' },
      {
        source: 'field',
      },
    );
    expect(field.particles?.backdrop).toEqual({
      enabled: true,
      source: 'field',
      color: '#112233',
      opacity: 0.5,
    });
    expect(BACKDROP_SOURCES).toEqual(['color', 'field']);
    expect(ALPHA_FADE_CURVES).toEqual(['linear', 'log', 'exp']);
  });

  it('toggles particle vibrant grade and recognises tuned grades as on', () => {
    expect(isVibrantGrade('off')).toBe(false);
    expect(isVibrantGrade('vibrant')).toBe(true);
    expect(isVibrantGrade({ exposure: 1 })).toBe(true);
    expect(withGrade({}, true)).toEqual({ particles: { grade: 'vibrant' } });
    expect(withGrade({ particles: { speed: 2 } }, false)).toEqual({
      particles: { speed: 2, grade: 'off' },
    });
  });

  it('overlays alpha fade, vibrance, grade and backdrop onto the base style', () => {
    const over = withBackdrop(
      withGrade(withRaster({}, { vibrance: 0.5, alphaFadeLow: 0.2, alphaFadeCurve: 'exp' }), true),
      DRAWN.particles.backdrop,
      { enabled: true, opacity: 0.4 },
    );
    const shown = shownStyle(over, DRAWN);
    expect(shown.raster.vibrance).toBe(0.5);
    expect(shown.raster.alphaFadeLow).toBe(0.2);
    expect(shown.raster.alphaFadeCurve).toBe('exp');
    expect(shown.particles.grade).toBe('vibrant');
    expect(shown.particles.backdrop).toEqual({
      enabled: true,
      source: 'color',
      color: '#000000',
      opacity: 0.4,
    });
  });
});
