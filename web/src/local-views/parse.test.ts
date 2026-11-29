// SPDX-License-Identifier: GPL-3.0-or-later
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { formatOf, LOCAL_MAX_BYTES, parseLocalFile, summarize } from './parse';

const fc = (features: unknown[]) => JSON.stringify({ type: 'FeatureCollection', features });
const point = (lng: number, lat: number, properties: Record<string, unknown> = {}) => ({
  type: 'Feature',
  properties,
  geometry: { type: 'Point', coordinates: [lng, lat] },
});

describe('formatOf', () => {
  it('reads the legacy drop formats by extension', () => {
    expect(formatOf('a.GeoJSON')).toBe('geojson');
    expect(formatOf('a.json')).toBe('geojson');
    expect(formatOf('t.kml')).toBe('kml');
    expect(formatOf('t.gpx')).toBe('gpx');
    expect(formatOf('s.zip')).toBe('zip');
    expect(formatOf('s.shp')).toBeNull();
    expect(formatOf('big.gpkg')).toBeNull();
    expect(formatOf('noext')).toBeNull();
  });
});

describe('summarize', () => {
  it('gives the extent, the geometry family and the attributes', () => {
    const s = summarize(
      JSON.parse(fc([point(6.1, 46.2, { name: 'Geneva', pop: 200 }), point(8.5, 47.4, { name: 'Zurich', kind: 'city' })])),
    );
    expect(s).toEqual({
      ok: true,
      data: expect.objectContaining({ geometry: 'point', extent: [6.1, 46.2, 8.5, 47.4], attributes: ['name', 'pop', 'kind'], count: 2 }),
    });
  });

  it('accepts multi geometries of one family and a single feature or geometry', () => {
    const multi = { type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: [[[0, 0], [1, 1]]] } };
    const line = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[2, 2], [3, 3]] } };
    expect(summarize({ type: 'FeatureCollection', features: [multi, line] })).toMatchObject({ ok: true, data: { geometry: 'line' } });
    expect(summarize(point(1, 2))).toMatchObject({ ok: true, data: { geometry: 'point', count: 1 } });
    expect(summarize({ type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] })).toMatchObject({
      ok: true,
      data: { geometry: 'polygon', count: 1 },
    });
  });

  it('refuses mixed geometry families, as legacy', () => {
    const line = { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } };
    expect(summarize({ type: 'FeatureCollection', features: [point(0, 0), line] })).toEqual({ ok: false, error: 'mixed_geometry' });
  });

  it('refuses coordinates out of longitude and latitude ranges', () => {
    expect(summarize(JSON.parse(fc([point(2600000, 1200000)])))).toEqual({ ok: false, error: 'out_of_range' });
    expect(summarize(JSON.parse(fc([point(10, 95)])))).toEqual({ ok: false, error: 'out_of_range' });
  });

  it('refuses what is not GeoJSON, or has no geometry', () => {
    expect(summarize({ hello: 1 })).toEqual({ ok: false, error: 'invalid_file' });
    expect(summarize({ type: 'FeatureCollection', features: [] })).toEqual({ ok: false, error: 'no_features' });
    expect(summarize({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: null }] })).toEqual({
      ok: false,
      error: 'no_features',
    });
    expect(summarize({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: ['a', 1] } }] })).toEqual({
      ok: false,
      error: 'invalid_file',
    });
    // Collections are not drawn by views.
    const gc = { type: 'Feature', properties: {}, geometry: { type: 'GeometryCollection', geometries: [] } };
    expect(summarize({ type: 'FeatureCollection', features: [gc] })).toEqual({ ok: false, error: 'no_features' });
  });

  it('drops features without geometry and keeps the others', () => {
    const s = summarize({ type: 'FeatureCollection', features: [point(1, 1), { type: 'Feature', properties: {}, geometry: null }] });
    expect(s).toMatchObject({ ok: true, data: { count: 1 } });
  });
});

describe('parseLocalFile', () => {
  const file = (name: string, body: BlobPart) => new File([body], name);

  it('reads a GeoJSON file', async () => {
    const r = await parseLocalFile(file('places.geojson', fc([point(6.1, 46.2, { name: 'Geneva' })])));
    expect(r).toMatchObject({ ok: true, data: { geometry: 'point', count: 1 } });
  });

  it('reads GPX and KML', async () => {
    const gpx = `<?xml version="1.0"?><gpx version="1.1" creator="t" xmlns="http://www.topografix.com/GPX/1/1">
      <wpt lat="46.2" lon="6.1"><name>A</name></wpt><wpt lat="46.5" lon="6.6"><name>B</name></wpt></gpx>`;
    expect(await parseLocalFile(file('walk.gpx', gpx))).toMatchObject({ ok: true, data: { geometry: 'point', count: 2 } });
    const kml = `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>
      <Placemark><name>L</name><LineString><coordinates>6.1,46.2 6.6,46.5</coordinates></LineString></Placemark></Document></kml>`;
    expect(await parseLocalFile(file('route.kml', kml))).toMatchObject({ ok: true, data: { geometry: 'line', attributes: ['name'] } });
  });

  it('reads a zipped shapefile and reprojects it from its .prj', async () => {
    const zip = readFileSync(path.resolve(import.meta.dirname, 'fixtures/places-lv95.zip'));
    const r = await parseLocalFile(file('places.zip', zip));
    expect(r).toMatchObject({ ok: true, data: { geometry: 'point', count: 2, attributes: expect.arrayContaining(['name']) } });
    if (!r.ok) return;
    // LV95 2 500 000 / 1 118 000 is about Geneva: 6.1 E, 46.2 N.
    const [w, s] = r.data.extent;
    expect(w).toBeCloseTo(6.13, 1);
    expect(s).toBeCloseTo(46.2, 1);
  });

  it('tells broken and unsupported files', async () => {
    expect(await parseLocalFile(file('broken.geojson', '{ nope'))).toEqual({ ok: false, error: 'invalid_file' });
    expect(await parseLocalFile(file('a.gpkg', 'x'))).toEqual({ ok: false, error: 'unsupported_format' });
    expect(await parseLocalFile(file('bad.zip', 'not a zip'))).toEqual({ ok: false, error: 'invalid_file' });
    expect(await parseLocalFile(file('empty.gpx', '<gpx xmlns="http://www.topografix.com/GPX/1/1"></gpx>'))).toEqual({
      ok: false,
      error: 'no_features',
    });
  });

  it('refuses files above the legacy limit before reading them', async () => {
    const big = { name: 'big.geojson', size: LOCAL_MAX_BYTES + 1, text: () => Promise.reject(new Error('read')) } as unknown as File;
    expect(await parseLocalFile(big)).toEqual({ ok: false, error: 'too_large' });
  });
});
