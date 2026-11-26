// SPDX-License-Identifier: GPL-3.0-or-later
// Development basemap at /basemap/ (docs/map.md): Vite's dev and preview
// servers serve the git-ignored folder (default <repo>/.basemap, or
// MAPX_BASEMAP_DIR) with HTTP range requests, as the S3 store or nginx do in
// production. The files are never in web/public, so `vite build` never
// copies them. A missing file answers 404, never the SPA's index.html.
import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';

import type { Plugin } from 'vite';

export const BASEMAP_PREFIX = '/basemap';

const TYPES: Readonly<Record<string, string>> = {
  '.pmtiles': 'application/vnd.pmtiles',
  '.pbf': 'application/x-protobuf',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
};

export type ByteRange = { start: number; end: number };

/**
 * One `bytes=` range of a file of `size` bytes: null when absent or not a
 * single byte range (the whole file is sent), 'unsatisfiable' when outside.
 */
export function parseRange(header: string | undefined, size: number): ByteRange | null | 'unsatisfiable' {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (m[1] === '' && m[2] === '')) return null;
  let start: number;
  let end: number;
  if (m[1] === '') {
    // Suffix: the last N bytes.
    const n = Number(m[2]);
    if (n === 0) return 'unsatisfiable';
    start = Math.max(0, size - n);
    end = size - 1;
  } else {
    start = Number(m[1]);
    end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
    if (end < start && m[2] !== '') return null;
  }
  return start >= size || end < start ? 'unsatisfiable' : { start, end };
}

type Next = (err?: unknown) => void;

/** Connect middleware serving `root`, mounted at BASEMAP_PREFIX. */
export function basemapHandler(root: string) {
  const base = path.resolve(root);
  return (req: IncomingMessage, res: ServerResponse, next: Next): void => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    const notFound = () => {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('not found\n');
    };
    let rel: string;
    try {
      rel = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    } catch {
      notFound();
      return;
    }
    const file = path.resolve(base, `.${path.posix.normalize(`/${rel}`)}`);
    if (!file.startsWith(base + path.sep)) {
      notFound();
      return;
    }
    let stat: fs.Stats;
    try {
      stat = fs.statSync(file);
    } catch {
      notFound();
      return;
    }
    if (!stat.isFile()) {
      notFound();
      return;
    }
    const range = parseRange(req.headers.range, stat.size);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', TYPES[path.extname(file)] ?? 'application/octet-stream');
    res.setHeader('ETag', `"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`);
    res.setHeader('Cache-Control', 'no-cache');
    if (range === 'unsatisfiable') {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${stat.size}`);
      res.end();
      return;
    }
    const { start, end } = range ?? { start: 0, end: stat.size - 1 };
    res.statusCode = range ? 206 : 200;
    if (range) res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
    res.setHeader('Content-Length', String(Math.max(0, end - start + 1)));
    if (req.method === 'HEAD' || stat.size === 0) {
      res.end();
      return;
    }
    fs.createReadStream(file, { start, end }).on('error', next).pipe(res);
  };
}

/** Vite plugin: /basemap/ from `root` in `vite` and `vite preview`. */
export function basemapDevServer(root: string): Plugin {
  const handler = basemapHandler(root);
  return {
    name: 'mapx-basemap',
    configureServer(server) {
      server.middlewares.use(BASEMAP_PREFIX, handler);
    },
    configurePreviewServer(server) {
      server.middlewares.use(BASEMAP_PREFIX, handler);
    },
  };
}
