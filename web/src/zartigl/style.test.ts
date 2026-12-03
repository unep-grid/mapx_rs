// SPDX-License-Identifier: GPL-3.0-or-later
import type { ZartiglStyle } from './runtime';
import {
  drawsParticles,
  drawsRaster,
  readRange,
  sameStyle,
  shownStyle,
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
});
