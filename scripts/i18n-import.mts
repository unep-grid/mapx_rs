// SPDX-License-Identifier: GPL-3.0-or-later
// Convert legacy MapX dictionaries into per-language JSON bundles (docs/i18n.md).
//
//   node scripts/i18n-import.mts <source>                      report missing counts only
//   node scripts/i18n-import.mts <source> --out <dir>          write <dir>/<lang>.json, all keys
//   node scripts/i18n-import.mts <source> --out <dir> --keys <bundle.json>
//                                                              only the keys of <bundle.json>
//
// <source> is a legacy dictionary directory (its top-level dict_*.json files)
// or one dictionary file. Legacy files are arrays of {id, en, fr, ...}; ids
// from several files are merged, the first non-empty text wins; texts are
// trimmed. Bundles are flat {id: text} objects with sorted keys; missing or
// blank texts are left out so the app falls back to English. Texts already
// present in an output bundle win over legacy texts, so reviewed translations
// are never overwritten and a second run can fill gaps from another source.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Texts of one key, by language code. */
export type Texts = Record<string, string>;
/** A flat bundle: key id to text. */
export type Bundle = Record<string, string>;

export interface Source {
  entries: Map<string, Texts>;
  /** English first, then the other codes in alphabetical order. */
  languages: string[];
  files: number;
  /** Same id and language with two different non-empty texts. */
  conflicts: number;
}

export interface LangReport {
  lang: string;
  translated: number;
  missing: number;
  total: number;
}

const LANG_RE = /^[a-z]{2,3}$/;
const DICT_RE = /^dict_.*\.json$/;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const filled = (s: string | undefined): s is string => s !== undefined && s.trim() !== '';

/** Validate one legacy dictionary (already JSON-parsed). */
export function parseEntries(data: unknown, file: string): Map<string, Texts> {
  if (!Array.isArray(data)) throw new Error(`${file}: expected an array of entries`);
  const out = new Map<string, Texts>();
  data.forEach((item: unknown, i) => {
    if (!isObject(item) || typeof item.id !== 'string' || item.id === '') {
      throw new Error(`${file}[${i}]: entry without a string id`);
    }
    const texts: Texts = {};
    for (const [k, v] of Object.entries(item)) {
      if (k === 'id') continue;
      if (!LANG_RE.test(k)) throw new Error(`${file}[${i}]: "${k}" is not a language code`);
      if (typeof v !== 'string') throw new Error(`${file}[${i}].${k}: expected a string`);
      texts[k] = v.trim();
    }
    out.set(item.id, texts);
  });
  return out;
}

/** Read a dictionary directory (top-level dict_*.json) or a single file. */
export function readSource(path: string): Source {
  const files = statSync(path).isDirectory()
    ? readdirSync(path)
        .filter((f) => DICT_RE.test(f))
        .sort()
        .map((f) => join(path, f))
    : [path];
  if (files.length === 0) throw new Error(`${path}: no dict_*.json file`);
  const entries = new Map<string, Texts>();
  const langs = new Set<string>();
  let conflicts = 0;
  for (const file of files) {
    for (const [id, texts] of parseEntries(JSON.parse(readFileSync(file, 'utf8')), file)) {
      const merged = entries.get(id) ?? {};
      for (const [lang, text] of Object.entries(texts)) {
        langs.add(lang);
        const prev = merged[lang];
        if (!filled(prev)) merged[lang] = text;
        else if (filled(text) && text !== prev) conflicts += 1;
      }
      entries.set(id, merged);
    }
  }
  const languages = [...langs].sort((a, b) => (a === 'en' ? -1 : b === 'en' ? 1 : a.localeCompare(b)));
  return { entries, languages, files: files.length, conflicts };
}

/**
 * Build one bundle per language. Without `keys` every legacy id is converted;
 * with `keys` only those ids are kept. Texts of `existing` bundles win.
 */
export function buildBundles(
  src: Source,
  opts: { keys?: string[]; existing?: Map<string, Bundle> } = {},
): { bundles: Map<string, Bundle>; report: LangReport[] } {
  const keys = [...(opts.keys ?? src.entries.keys())].sort();
  const bundles = new Map<string, Bundle>();
  const report: LangReport[] = [];
  for (const lang of src.languages) {
    const prev = opts.existing?.get(lang) ?? {};
    const bundle: Bundle = {};
    for (const key of keys) {
      const own = prev[key];
      const legacy = src.entries.get(key)?.[lang];
      if (filled(own)) bundle[key] = own;
      else if (filled(legacy)) bundle[key] = legacy;
    }
    bundles.set(lang, bundle);
    const translated = Object.keys(bundle).length;
    report.push({ lang, translated, missing: keys.length - translated, total: keys.length });
  }
  return { bundles, report };
}

export function formatReport(report: LangReport[]): string[] {
  return report.map((r) => `${r.lang}  translated=${r.translated} missing=${r.missing} total=${r.total}`);
}

function readBundle(file: string): Bundle {
  const data: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isObject(data)) throw new Error(`${file}: expected a JSON object`);
  const out: Bundle = {};
  for (const [k, v] of Object.entries(data)) {
    if (typeof v !== 'string') throw new Error(`${file}.${k}: expected a string`);
    out[k] = v;
  }
  return out;
}

export interface Io {
  log: (line: string) => void;
  error: (line: string) => void;
}

const USAGE = 'usage: node scripts/i18n-import.mts <source> [--out <dir>] [--keys <bundle.json>]';

/** CLI entry; returns the exit code (0 ok, 1 failure, 2 usage). */
export function run(argv: string[], io: Io): number {
  let source: string | undefined;
  let out: string | undefined;
  let keysFile: string | undefined;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--out' || a === '--keys') {
      const v = argv[i + 1];
      if (v === undefined) return usage(io);
      if (a === '--out') out = v;
      else keysFile = v;
      i += 1;
    } else if (a !== undefined && !a.startsWith('--') && source === undefined) {
      source = a;
    } else {
      return usage(io);
    }
  }
  if (source === undefined) return usage(io);
  try {
    const src = readSource(source);
    const keys = keysFile === undefined ? undefined : Object.keys(readBundle(keysFile));
    const existing = new Map<string, Bundle>();
    if (out !== undefined) {
      for (const lang of src.languages) {
        const file = join(out, `${lang}.json`);
        if (existsSync(file)) existing.set(lang, readBundle(file));
      }
    }
    const { bundles, report } = buildBundles(src, { keys, existing });
    io.log(
      `i18n-import: ${report[0]?.total ?? 0} keys, ${src.languages.length} languages, ` +
        `${src.files} files, ${src.conflicts} conflicts`,
    );
    for (const line of formatReport(report)) io.log(line);
    if (out !== undefined) {
      mkdirSync(out, { recursive: true });
      for (const [lang, bundle] of bundles) {
        writeFileSync(join(out, `${lang}.json`), `${JSON.stringify(bundle, null, 2)}\n`);
      }
      io.log(`wrote ${bundles.size} bundles to ${out}`);
    }
    return 0;
  } catch (e) {
    io.error(`i18n-import: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}

function usage(io: Io): number {
  io.error(USAGE);
  return 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = run(process.argv.slice(2), {
    log: (l) => console.log(l),
    error: (l) => console.error(l),
  });
}
