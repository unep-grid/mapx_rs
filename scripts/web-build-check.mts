// SPDX-License-Identifier: GPL-3.0-or-later
// Build check of the web app (docs/map.md):
//
//   node scripts/web-build-check.mts [web/dist]
//
// Run after `vite build`. Fails when THIRD_PARTY_NOTICES.md is missing, when
// basemap data (basemap/) was copied into the build, when a script is
// emitted as .mjs (default nginx serves it as octet-stream, so the module
// worker is refused), when the MapLibre worker is missing, or when the e2e
// hook `__mapx_map` reached a shipped chunk.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Build files by path relative to dist (`/` separators) to text content. */
export type BuildFiles = Map<string, string>;

const HOOK = '__mapx_map';
const WORKER = /^assets\/maplibre-gl-worker-[^/]+\.js$/;

export function checkBuild(files: BuildFiles): string[] {
  const errors: string[] = [];
  const paths = [...files.keys()];
  if (!files.has('THIRD_PARTY_NOTICES.md')) errors.push('THIRD_PARTY_NOTICES.md missing');
  const basemap = paths.filter((p) => p === 'basemap' || p.startsWith('basemap/'));
  if (basemap.length > 0) errors.push(`basemap data in the build: ${basemap.join(', ')}`);
  const mjs = paths.filter((p) => p.endsWith('.mjs'));
  if (mjs.length > 0)
    errors.push(`.mjs file (served as octet-stream by default nginx): ${mjs.join(', ')}`);
  if (!paths.some((p) => WORKER.test(p)))
    errors.push('MapLibre worker (assets/maplibre-gl-worker-*.js) missing');
  for (const [path, body] of files) {
    if (/\.(m?js|html)$/.test(path) && body.includes(HOOK))
      errors.push(`test hook ${HOOK} in ${path}`);
  }
  return errors;
}

function walk(dir: string, root: string, out: BuildFiles): void {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, root, out);
    else {
      const rel = relative(root, full).split(sep).join('/');
      // Only scripts and pages are searched for the hook; others are listed.
      out.set(rel, /\.(m?js|html)$/.test(rel) ? readFileSync(full, 'utf8') : '');
    }
  }
}

export interface Io {
  log: (line: string) => void;
  error: (line: string) => void;
}

export function run(argv: string[], io: Io): number {
  const [dist = 'web/dist'] = argv;
  try {
    const files: BuildFiles = new Map();
    walk(dist, dist, files);
    const errors = checkBuild(files);
    if (errors.length > 0) {
      for (const e of errors) io.error(`web-build-check: ${e}`);
      return 1;
    }
    io.log(
      `web-build-check: ${files.size} files, notices present, no basemap data, no .mjs, no test hook`,
    );
    return 0;
  } catch (e) {
    io.error(`web-build-check: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = run(process.argv.slice(2), {
    log: (l) => console.log(l),
    error: (l) => console.error(l),
  });
}
