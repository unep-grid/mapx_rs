// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import {
  type CogStyle,
  colorize,
  cogTileUrl,
  decodeCogStyle,
  encodeCogStyle,
  parseCogTile,
  tileBbox,
  tileWindow,
} from './cog-style';

/** A grey ramp of 256 entries: black to white, opaque. */
const grey = () =>
  Uint8Array.from({ length: 256 * 4 }, (_, i) => (i % 4 === 3 ? 255 : Math.floor(i / 4)));

const band: CogStyle = {
  mode: 'band',
  band: 1,
  min: 0,
  max: 100,
  palette: 'viridis',
  reverse: false,
  log: false,
  opacity: 0.8,
  fade: null,
  nodata: null,
};

describe('raster style (vr)', () => {
  it('decodes the stored style, an image or a band', () => {
    expect(decodeCogStyle({ style: { ...band, extra: 1 } })).toEqual(band);
    expect(decodeCogStyle({ style: { mode: 'rgb', opacity: 1, band: null } })).toMatchObject({
      mode: 'rgb',
      opacity: 1,
      band: 1,
    });
    // Missing or broken: the defaults, never a crash.
    expect(decodeCogStyle({})?.mode).toBe('band');
    expect(decodeCogStyle({ style: { min: 5, max: 1 } })).toMatchObject({ min: 0, max: 1 });
  });

  it('encodes what the API checks (every key, optional ones null)', () => {
    expect(encodeCogStyle(band)).toEqual({ ...band });
    expect(encodeCogStyle({ ...band, mode: 'rgb' })).toEqual({ mode: 'rgb', opacity: 0.8 });
  });

  it('puts the file and the colouring in the tile URL, never the opacity', () => {
    const url = cogTileUrl('https://app.test/api/projects/P/views/V/file', band);
    expect(url.startsWith('cog://')).toBe(true);
    expect(url).not.toContain('opacity');
    const tile = parseCogTile(url.replace('{z}', '3').replace('{x}', '4').replace('{y}', '2'));
    expect(tile).toEqual({
      file: 'https://app.test/api/projects/P/views/V/file',
      z: 3,
      x: 4,
      y: 2,
      style: { ...band, opacity: 1 },
    });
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

  it('draws an image from its three bands', () => {
    const out = colorize({
      rgb: [new Uint8Array([10]), new Uint8Array([20]), new Uint8Array([30])],
      values: new Uint8Array([0]),
      nodata: null,
      style: { ...band, mode: 'rgb' },
      lut: new Uint8Array(0),
      width: 1,
      height: 1,
    });
    expect(Array.from(out)).toEqual([10, 20, 30, 255]);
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
