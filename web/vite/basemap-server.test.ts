// SPDX-License-Identifier: GPL-3.0-or-later
// @vitest-environment node
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { BASEMAP_PREFIX, basemapHandler, parseRange } from './basemap-server';

describe('parseRange', () => {
  it.each([
    [undefined, null],
    ['bytes=0-9', { start: 0, end: 9 }],
    ['bytes=90-', { start: 90, end: 99 }],
    ['bytes=-10', { start: 90, end: 99 }],
    ['bytes=-500', { start: 0, end: 99 }],
    ['bytes=50-5000', { start: 50, end: 99 }],
    ['bytes=100-', 'unsatisfiable'],
    ['bytes=-0', 'unsatisfiable'],
    ['bytes=0-1,4-5', null],
    ['items=0-1', null],
    ['bytes=-', null],
    ['bytes=9-2', null],
  ])('%s of 100 bytes', (header, expected) => {
    expect(parseRange(header, 100)).toEqual(expected);
  });
});

describe('basemapHandler', () => {
  let dir: string;
  let server: http.Server;
  let base: string;
  const body = Buffer.from('0123456789abcdefghij');

  beforeAll(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mapx-basemap-test-'));
    fs.writeFileSync(path.join(dir, 'world.pmtiles'), body);
    fs.mkdirSync(path.join(dir, 'fonts', 'Noto Sans Regular'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'fonts', 'Noto Sans Regular', '0-255.pbf'), Buffer.from([1, 2, 3]));
    fs.writeFileSync(path.join(os.tmpdir(), 'mapx-outside.txt'), 'secret');
    const handler = basemapHandler(dir);
    // What connect does for Vite: strip the mount prefix, then fall through
    // to the SPA fallback, which must never answer under /basemap/.
    const spa = (res: http.ServerResponse) => {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html>');
    };
    server = http.createServer((req, res) => {
      if (!req.url?.startsWith(`${BASEMAP_PREFIX}/`)) return spa(res);
      req.url = req.url.slice(BASEMAP_PREFIX.length);
      handler(req, res, () => spa(res));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('serves a whole file with its type and range support', async () => {
    const res = await fetch(`${base}/basemap/world.pmtiles`);
    expect(res.status).toBe(200);
    expect(res.headers.get('accept-ranges')).toBe('bytes');
    expect(res.headers.get('content-type')).toBe('application/vnd.pmtiles');
    expect(res.headers.get('etag')).toMatch(/^".+"$/);
    expect(Buffer.from(await res.arrayBuffer())).toEqual(body);
  });

  it('answers a byte range with 206 and Content-Range', async () => {
    const res = await fetch(`${base}/basemap/world.pmtiles`, { headers: { Range: 'bytes=2-5' } });
    expect(res.status).toBe(206);
    expect(res.headers.get('content-range')).toBe('bytes 2-5/20');
    expect(res.headers.get('content-length')).toBe('4');
    expect(await res.text()).toBe('2345');
  });

  it('answers 416 outside the file', async () => {
    const res = await fetch(`${base}/basemap/world.pmtiles`, { headers: { Range: 'bytes=40-' } });
    expect(res.status).toBe(416);
    expect(res.headers.get('content-range')).toBe('bytes */20');
  });

  it('serves URL-encoded font paths', async () => {
    const res = await fetch(`${base}/basemap/fonts/Noto%20Sans%20Regular/0-255.pbf`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/x-protobuf');
  });

  it('answers HEAD without a body', async () => {
    const res = await fetch(`${base}/basemap/world.pmtiles`, { method: 'HEAD' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-length')).toBe('20');
  });

  it.each(['/basemap/missing.pmtiles', '/basemap/fonts', '/basemap/..%2fmapx-outside.txt', '/basemap/%E0%A4%A'])(
    'answers 404 for %s, never the SPA page',
    async (url) => {
      const res = await fetch(`${base}${url}`);
      expect(res.status).toBe(404);
      expect(res.headers.get('content-type')).not.toContain('html');
    },
  );
});
