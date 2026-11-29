// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkBuild, run, type BuildFiles } from './web-build-check.mts';

const good = (): BuildFiles =>
  new Map<string, string>([
    ['index.html', '<!doctype html>'],
    ['THIRD_PARTY_NOTICES.md', '# Third-party notices'],
    ['assets/index-A1.js', 'console.log(1)'],
    ['assets/MapView-B2.js', 'new URL("maplibre-gl-worker-C3.js")'],
    ['assets/maplibre-gl-worker-C3.js', 'self.onmessage=()=>{}'],
    ['assets/index-D4.css', 'body{}'],
  ]);

test('a clean production build passes', () => {
  assert.deepEqual(checkBuild(good()), []);
});

test('the notices must ship with the build', () => {
  const files = good();
  files.delete('THIRD_PARTY_NOTICES.md');
  assert.deepEqual(checkBuild(files), ['THIRD_PARTY_NOTICES.md missing']);
});

test('basemap data must never be in the build', () => {
  const files = good();
  files.set('basemap/world.pmtiles', '');
  files.set('basemap/fonts/OFL.txt', '');
  assert.deepEqual(checkBuild(files), [
    'basemap data in the build: basemap/world.pmtiles, basemap/fonts/OFL.txt',
  ]);
});

test('scripts must be .js, which every server serves as JavaScript', () => {
  const files = good();
  files.delete('assets/maplibre-gl-worker-C3.js');
  files.set('assets/maplibre-gl-worker-C3.mjs', '');
  assert.deepEqual(checkBuild(files), [
    '.mjs file (served as octet-stream by default nginx): assets/maplibre-gl-worker-C3.mjs',
    'MapLibre worker (assets/maplibre-gl-worker-*.js) missing',
  ]);
});

test('the e2e map hook must not ship', () => {
  const files = good();
  files.set('assets/MapView-B2.js', 'window.__mapx_map=m');
  assert.deepEqual(checkBuild(files), ['test hook __mapx_map in assets/MapView-B2.js']);
});

test('run reads a dist folder and reports one line', () => {
  const dist = mkdtempSync(join(tmpdir(), 'mapx-build-'));
  mkdirSync(join(dist, 'assets'));
  for (const [path, body] of good()) writeFileSync(join(dist, path), body);
  const out: string[] = [];
  const io = { log: (l: string) => out.push(l), error: (l: string) => out.push(`E ${l}`) };
  assert.equal(run([dist], io), 0);
  assert.deepEqual(out, [
    'web-build-check: 6 files, notices present, no basemap data, no .mjs, no test hook',
  ]);

  mkdirSync(join(dist, 'basemap'));
  writeFileSync(join(dist, 'basemap', 'world.pmtiles'), '');
  out.length = 0;
  assert.equal(run([dist], io), 1);
  assert.deepEqual(out, ['E web-build-check: basemap data in the build: basemap/world.pmtiles']);
  assert.equal(run([join(dist, 'nope')], io), 1);
});
