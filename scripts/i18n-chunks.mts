// SPDX-License-Identifier: GPL-3.0-or-later
// Build check: each non-English bundle is its own lazy chunk (docs/i18n.md).
//
//   node scripts/i18n-chunks.mts [web/dist] [web/src/i18n/locales]
//
// Run after `vite build`. Fails when a language has no chunk or several, when
// its chunk holds none of its texts, or when a text of a non-English bundle
// (one that differs from every English text) is in a chunk loaded at start:
// the entry script or a module preload of index.html.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Bundle = Record<string, string>;

export interface Build {
  html: string;
  /** File name (in assets/) to content, JavaScript chunks only. */
  assets: Map<string, string>;
  english: Bundle;
  /** Non-English bundles by language. */
  bundles: Map<string, Bundle>;
}

const SCRIPT_RE = /<script\b[^>]*\btype="module"[^>]*\bsrc="[^"]*\/assets\/([^"/]+\.js)"/g;
const PRELOAD_RE = /<link\b[^>]*\brel="modulepreload"[^>]*\bhref="[^"]*\/assets\/([^"/]+\.js)"/g;

/** Chunks index.html loads at start. */
export function eagerScripts(html: string): string[] {
  return [...html.matchAll(SCRIPT_RE), ...html.matchAll(PRELOAD_RE)].map((m) => m[1] ?? '');
}

/** The forms a text can take inside a chunk: raw, or with \u escapes. */
function forms(text: string): string[] {
  const escaped = text.replace(
    /[^\x20-\x7e]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  return escaped === text ? [text] : [text, escaped];
}

const holds = (chunk: string, text: string): boolean => forms(text).some((f) => chunk.includes(f));

/** Shortest text probed in eager chunks: shorter words match by chance (`de`, `sur`). */
const MIN_PROBE = 4;

/**
 * Whether an eager chunk holds `text` as a whole string literal (a leaked
 * bundle holds its texts quoted), not as a part of another text or of code.
 */
const holdsLiteral = (chunk: string, text: string): boolean =>
  [...text].length >= MIN_PROBE &&
  forms(text).some((f) => ['"', "'", '`'].some((q) => chunk.includes(q + f + q)));

export function checkChunks(build: Build): string[] {
  const eager = eagerScripts(build.html);
  if (eager.length === 0) return ['index.html: no module script'];
  const errors: string[] = [];
  const englishTexts = new Set(Object.values(build.english));
  for (const [lang, bundle] of build.bundles) {
    const own = [...new Set(Object.values(bundle))].filter((t) => !englishTexts.has(t));
    const chunks = [...build.assets.keys()].filter((name) => name.startsWith(`${lang}-`));
    if (chunks.length !== 1) {
      errors.push(`${lang}: expected 1 chunk, found ${chunks.length}`);
      continue;
    }
    const chunk = chunks[0] ?? '';
    if (own.length > 0 && !own.some((t) => holds(build.assets.get(chunk) ?? '', t))) {
      errors.push(`${lang}: chunk ${chunk} holds none of its texts`);
    }
    for (const name of eager) {
      const content = build.assets.get(name) ?? '';
      for (const text of own) {
        if (holdsLiteral(content, text))
          errors.push(`${lang}: text ${JSON.stringify(text)} is in eager chunk ${name}`);
      }
    }
  }
  return errors;
}

function readBundle(file: string): Bundle {
  return JSON.parse(readFileSync(file, 'utf8')) as Bundle;
}

export interface Io {
  log: (line: string) => void;
  error: (line: string) => void;
}

/** CLI entry; returns the exit code. */
export function run(argv: string[], io: Io): number {
  const [dist = 'web/dist', locales = 'web/src/i18n/locales'] = argv;
  try {
    const assetsDir = join(dist, 'assets');
    const assets = new Map(
      readdirSync(assetsDir)
        .filter((f) => f.endsWith('.js'))
        .map((f) => [f, readFileSync(join(assetsDir, f), 'utf8')] as const),
    );
    const bundles = new Map(
      readdirSync(locales)
        .filter((f) => f.endsWith('.json') && f !== 'en.json')
        .sort()
        .map((f) => [f.slice(0, -'.json'.length), readBundle(join(locales, f))] as const),
    );
    const html = readFileSync(join(dist, 'index.html'), 'utf8');
    const errors = checkChunks({
      html,
      assets,
      english: readBundle(join(locales, 'en.json')),
      bundles,
    });
    if (errors.length > 0) {
      for (const e of errors) io.error(`i18n-chunks: ${e}`);
      return 1;
    }
    io.log(
      `i18n-chunks: ${bundles.size} lazy language chunks, no locale text in ` +
        `${eagerScripts(html).length} eager chunks`,
    );
    return 0;
  } catch (e) {
    io.error(`i18n-chunks: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = run(process.argv.slice(2), {
    log: (l) => console.log(l),
    error: (l) => console.error(l),
  });
}
