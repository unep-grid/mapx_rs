// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import {
  type CogStyle,
  colorize,
  cogTileUrl,
  DEFAULT_COG_STYLE,
  decodeCogStyle,
  drawsRamp,
  encodeCogStyle,
  parseCogTile,
  pickOverview,
  pixelWindow,
  shade,
  tileBbox,
  tileWindow,
} from './cog-style';

/** A grey ramp of 256 entries: black to white, opaque. */
const grey = () =>
  Uint8Array.from({ length: 256 * 4 }, (_, i) => (i % 4 === 3 ? 255 : Math.floor(i / 4)));

const band: CogStyle = {
  ...DEFAULT_COG_STYLE,
  mode: 'continuous',
  min: 0,
  max: 100,
  opacity: 0.8,
};

const tileOf = (url: string) =>
  parseCogTile(url.replace('{z}', '3').replace('{x}', '4').replace('{y}', '2'));

describe('raster style (vr)', () => {
  it('decodes the stored style; a style before the modes still reads', () => {
    expect(decodeCogStyle({ style: { ...band, extra: 1 } })).toEqual(band);
    expect(decodeCogStyle({ style: { mode: 'band', min: 1, max: 9 } })).toMatchObject({
      mode: 'continuous',
      min: 1,
      max: 9,
    });
    expect(decodeCogStyle({ style: { mode: 'rgb', opacity: 1, band: null } })).toMatchObject({
      mode: 'rgb',
      band: 1,
      rgb: { bands: [1, 2, 3], min: 0, max: 255 },
    });
    // Missing or broken: the defaults, never a crash.
    expect(decodeCogStyle({}).mode).toBe('continuous');
    expect(decodeCogStyle({ style: { min: 5, max: 1 } })).toMatchObject({ min: 0, max: 1 });
    expect(
      decodeCogStyle({ style: { hillshade: { azimuth: 400, altitude: 30, z: -1 } } }).hillshade,
    ).toEqual({ ...DEFAULT_COG_STYLE.hillshade, altitude: 30 });
    expect(decodeCogStyle({ style: { hillshade: { z: 2e6 } } }).hillshade.z).toBe(1);
    expect(decodeCogStyle({ style: { rgb: { bands: [4, 3], min: 0, max: 9 } } }).rgb).toEqual(
      DEFAULT_COG_STYLE.rgb,
    );
  });

  it('has a ramp legend when its band goes through the ramp', () => {
    expect(drawsRamp(band)).toBe(true);
    expect(drawsRamp({ ...band, mode: 'rgb' })).toBe(false);
    const relief = { ...band, mode: 'hillshade' as const };
    expect(drawsRamp(relief)).toBe(false);
    expect(drawsRamp({ ...relief, hillshade: { ...relief.hillshade, blend: true } })).toBe(true);
  });

  it('encodes every part, whatever the mode (the API keeps them all)', () => {
    expect(encodeCogStyle(band)).toEqual({ ...band });
    expect(encodeCogStyle({ ...band, mode: 'rgb' })).toMatchObject({ mode: 'rgb', band: 1 });
  });

  it('names a tile by its file and what its mode draws, never the opacity', () => {
    const file = 'https://app.test/api/projects/P/views/V/file';
    const url = cogTileUrl(file, band);
    expect(url.startsWith('cog://')).toBe(true);
    expect(url).not.toMatch(/opacity|hillshade|rgb/);
    expect(tileOf(url)).toEqual({ file, z: 3, x: 4, y: 2, style: { ...band, opacity: 1 } });
    // A part the mode does not draw: the same tiles.
    const sun = { ...band, hillshade: { ...band.hillshade, azimuth: 90 } };
    expect(cogTileUrl(file, sun)).toBe(url);
    const relief = { ...sun, mode: 'hillshade' as const };
    expect(tileOf(cogTileUrl(file, relief))?.style.hillshade.azimuth).toBe(90);
    // Without the blend, the ramp is not drawn.
    expect(cogTileUrl(file, { ...relief, palette: 'magma' })).toBe(cogTileUrl(file, relief));
    const blend = { ...relief, hillshade: { ...relief.hillshade, blend: true } };
    expect(cogTileUrl(file, { ...blend, palette: 'magma' })).not.toBe(cogTileUrl(file, blend));
    expect(parseCogTile('cog://nothing')).toBeNull();
  });

  it('gives the Web Mercator box of a tile', () => {
    const [w, s, e, n] = tileBbox(0, 0, 0);
    expect(w).toBeCloseTo(-20037508.34, 1);
    expect(n).toBeCloseTo(20037508.34, 1);
    expect(e).toBeCloseTo(-w, 6);
    expect(s).toBeCloseTo(-n, 6);
    const [w1, , e1] = tileBbox(1, 1, 0);
    expect(w1).toBeCloseTo(0, 6);
    expect(e1).toBeCloseTo(20037508.34, 1);
  });

  it('colours values over the domain; nodata, NaN and masked pixels stay clear', () => {
    const lut = grey();
    const values = new Float32Array([0, 50, 100, 150, -9999, Number.NaN]);
    const out = colorize({ values, nodata: -9999, style: band, lut, width: 6, height: 1 });
    expect(Array.from(out.slice(0, 4))).toEqual([0, 0, 0, 255]);
    expect(out[4]).toBe(128);
    // Above the domain: clamped to its end.
    expect(Array.from(out.slice(12, 16))).toEqual([255, 255, 255, 255]);
    expect(out[19]).toBe(0);
    expect(out[23]).toBe(0);
    const mask = new Uint8Array([255, 0, 255, 255, 255, 255]);
    expect(colorize({ values, nodata: null, style: band, lut, mask, width: 6, height: 1 })[7]).toBe(
      0,
    );
  });

  it('spreads a log scale over decades', () => {
    const lut = grey();
    const values = new Float32Array([1, 10, 100]);
    const log = { ...band, min: 1, max: 100, log: true };
    const out = colorize({ values, nodata: null, style: log, lut, width: 3, height: 1 });
    expect([out[0], out[4], out[8]]).toEqual([0, 128, 255]);
  });

  it('draws an image from three bands over one stretch', () => {
    const image = { ...band, mode: 'rgb' as const };
    const one = (v: number) => new Uint16Array([v]);
    const input = { values: one(0), nodata: null, lut: new Uint8Array(0), width: 1, height: 1 };
    const bytes = colorize({ ...input, rgb: [one(10), one(20), one(30)], style: image });
    expect(Array.from(bytes)).toEqual([10, 20, 30, 255]);
    const wide = { ...image, rgb: { bands: [1, 2, 3] as const, min: 0, max: 1000 } };
    const out = colorize({ ...input, rgb: [one(0), one(500), one(2000)], style: wide });
    expect(Array.from(out)).toEqual([0, 128, 255, 255]);
  });

  it('leaves out image pixels whose three bands are the nodata', () => {
    const out = colorize({
      rgb: [new Uint8Array([0, 0]), new Uint8Array([0, 5]), new Uint8Array([0, 0])],
      values: new Uint8Array([0, 0]),
      nodata: 0,
      style: { ...band, mode: 'rgb' },
      lut: new Uint8Array(0),
      width: 2,
      height: 1,
    });
    expect(Array.from(out)).toEqual([0, 0, 0, 0, 0, 5, 0, 255]);
  });
});

describe('hillshade', () => {
  const sun = DEFAULT_COG_STYLE.hillshade; // 315°, 45°
  /** A 3 × 3 window (one pixel and its border) rising along x by `dx` per cell. */
  const ramp = (dx: number, dy = 0) =>
    Float32Array.from({ length: 9 }, (_, i) => (i % 3) * dx + Math.floor(i / 3) * dy);

  it('lights flat ground by the height of the sun', () => {
    const [s = 0] = shade(new Float32Array(9), 1, 1, 10, null, sun);
    expect(s).toBeCloseTo(Math.SQRT1_2, 6);
  });

  it('lights slopes facing the sun (north-west), shades the others', () => {
    // Rising to the east: faces west, toward the sun; rising to the west: away.
    const [west = 0] = shade(ramp(10), 1, 1, 10, null, sun);
    const [east = 0] = shade(ramp(-10), 1, 1, 10, null, sun);
    expect(west).toBeGreaterThan(Math.SQRT1_2);
    expect(east).toBeLessThan(Math.SQRT1_2);
    // Rising to the south (rows go down): faces north, toward the sun too.
    const [north = 0] = shade(ramp(0, 10), 1, 1, 10, null, sun);
    expect(north).toBeGreaterThan(Math.SQRT1_2);
    // Exaggerated, the slope away from the sun gets darker.
    const [steep = 0] = shade(ramp(-10), 1, 1, 10, null, { ...sun, z: 3 });
    expect(steep).toBeLessThan(east);
  });

  it('leaves nodata clear; a missing neighbour counts as the centre', () => {
    const values = ramp(10);
    values[4] = -9999;
    expect(shade(values, 1, 1, 10, -9999, sun)[0]).toBeNaN();
    const edge = new Float32Array(9);
    edge[0] = -9999;
    expect(shade(edge, 1, 1, 10, -9999, sun)[0]).toBeCloseTo(Math.SQRT1_2, 6);
  });

  it('draws grey relief, or the ramp shaded', () => {
    const relief = { ...band, mode: 'hillshade' as const };
    const flat = new Float32Array(9).fill(50);
    const input = { values: flat, nodata: null, lut: grey(), width: 1, height: 1, cell: 10 };
    const g = Math.round(Math.SQRT1_2 * 255);
    expect(Array.from(colorize({ ...input, style: relief }))).toEqual([g, g, g, 255]);
    const blend = { ...relief, hillshade: { ...relief.hillshade, blend: true } };
    const c = Math.round(128 * Math.SQRT1_2);
    expect(Array.from(colorize({ ...input, style: blend }))).toEqual([c, c, c, 255]);
  });
});

describe('tileWindow', () => {
  const tile = [0, 0, 256, 256] as const;

  it('is the whole tile inside the file', () => {
    expect(tileWindow(tile, [-10, -10, 300, 300], 256)).toEqual({
      bbox: [0, 0, 256, 256],
      x: 0,
      y: 0,
      width: 256,
      height: 256,
    });
  });

  it('is the part of the file, on whole pixels, placed from the top', () => {
    expect(tileWindow(tile, [10.5, 100, 20.2, 200], 256)).toEqual({
      bbox: [10, 100, 21, 200],
      x: 10,
      y: 56,
      width: 11,
      height: 100,
    });
  });

  it('keeps a tiny file one pixel; nothing outside', () => {
    const far = [0, 0, 2 ** 20, 2 ** 20] as const;
    expect(tileWindow(far, [5, 5, 6, 6], 256)).toMatchObject({ width: 1, height: 1 });
    expect(tileWindow(tile, [300, 0, 400, 10], 256)).toBeNull();
  });
});

describe('pickOverview and pixelWindow', () => {
  const levels = [
    { index: 0, width: 1024, height: 1024, resX: 10, resY: 10 },
    { index: 1, width: 512, height: 512, resX: 20, resY: 20 },
    { index: 2, width: 256, height: 256, resX: 40, resY: 40 },
  ];

  it('picks an exact-match overview without skipping to the finer level', () => {
    expect(pickOverview(levels, 20)?.index).toBe(1);
    expect(pickOverview(levels, 40)?.index).toBe(2);
    expect(pickOverview(levels, 10)?.index).toBe(0);
    // Overzooming past native resolution picks the finest level.
    expect(pickOverview(levels, 2)?.index).toBe(0);
    expect(pickOverview([], 10)).toBeNull();
  });

  it('computes an exact 1:1 window and never collapses to 0x0 on extreme overzoom', () => {
    const file = [0, 0, 10240, 10240] as const;
    // Exact 256px tile on level 0 (10 m/px): 2560 m wide.
    expect(pixelWindow([2560, 7680, 5120, 10240], file, 1024, 1024)).toEqual([256, 0, 512, 256]);
    // Sub-pixel overzoom box (0.1 source pixels wide): still at least 1x1.
    const [x0, y0, x1, y1] = pixelWindow([101, 101, 102, 102], file, 1024, 1024);
    expect(x1 - x0).toBeGreaterThanOrEqual(1);
    expect(y1 - y0).toBeGreaterThanOrEqual(1);
  });
});
