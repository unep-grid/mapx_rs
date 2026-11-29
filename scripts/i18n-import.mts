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
  placeholders: PlaceholderReport;
}

/** Texts whose legacy placeholders were rewritten or dropped. */
export interface PlaceholderReport {
  /** `%s` rewritten to positional `{{0}}`, `{{1}}`, ... */
  normalised: number;
  /** `%s` mixed with `{{n}}` or another printf token: dropped. */
  ambiguous: number;
  /** Placeholders differ from the English text of the key: dropped. */
  mismatched: number;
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

/** Own property only: ids such as `constructor` must not read Object.prototype. */
const own = (obj: Readonly<Record<string, string>>, key: string): string | undefined =>
  Object.hasOwn(obj, key) ? obj[key] : undefined;

const PRINTF_RE = /%(?:\d+\$)?[a-z]/g;
const POSITIONAL_RE = /\{\{\s*\d+\s*\}\}/;
const NAMED_RE = /\{\{\s*(\w+)\s*\}\}/g;

const placeholderNames = (text: string): string =>
  [...text.matchAll(NAMED_RE)]
    .map((m) => m[1])
    .sort()
    .join(',');

/**
 * Rewrite legacy printf `%s` to positional `{{0}}`, `{{1}}`, ... (the
 * convention the legacy dictionaries already use elsewhere), then drop texts
 * whose placeholders cannot work: mixed or other printf tokens, or a set of
 * placeholders that differs from the English text of the same key.
 */
function normalisePlaceholders(entries: Map<string, Texts>): PlaceholderReport {
  const report: PlaceholderReport = { normalised: 0, ambiguous: 0, mismatched: 0 };
  for (const texts of entries.values()) {
    for (const [lang, text] of Object.entries(texts)) {
      const tokens = text.match(PRINTF_RE);
      if (!tokens) continue;
      if (tokens.some((t) => t !== '%s') || POSITIONAL_RE.test(text)) {
        report.ambiguous += 1;
        delete texts[lang];
        continue;
      }
      let n = 0;
      texts[lang] = text.replace(PRINTF_RE, () => `{{${n++}}}`);
      report.normalised += 1;
    }
    const en = texts.en;
    if (!filled(en)) continue;
    const want = placeholderNames(en);
    for (const [lang, text] of Object.entries(texts)) {
      if (lang !== 'en' && filled(text) && placeholderNames(text) !== want) {
        report.mismatched += 1;
        delete texts[lang];
      }
    }
  }
  return report;
}

/** Validate one legacy dictionary (already JSON-parsed); rows in file order. */
export function parseEntries(data: unknown, file: string): [string, Texts][] {
  if (!Array.isArray(data)) throw new Error(`${file}: expected an array of entries`);
  const out: [string, Texts][] = [];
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
    out.push([item.id, texts]);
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
  const placeholders = normalisePlaceholders(entries);
  const languages = [...langs].sort((a, b) =>
    a === 'en' ? -1 : b === 'en' ? 1 : a.localeCompare(b),
  );
  return { entries, languages, files: files.length, conflicts, placeholders };
}

/**
 * Build one bundle per language. Without `keys` every legacy id is converted
 * and every key of the `existing` bundles is kept; with `keys` only those ids
 * are kept (the only case where keys are pruned). Texts of `existing` win.
 */
export function buildBundles(
  src: Source,
  opts: { keys?: string[]; existing?: Map<string, Bundle> } = {},
): { bundles: Map<string, Bundle>; report: LangReport[] } {
  const all = new Set(opts.keys ?? src.entries.keys());
  if (!opts.keys)
    for (const b of opts.existing?.values() ?? []) for (const k of Object.keys(b)) all.add(k);
  const keys = [...all].sort();
  const bundles = new Map<string, Bundle>();
  const report: LangReport[] = [];
  for (const lang of src.languages) {
    const prev = opts.existing?.get(lang) ?? {};
    const rows: [string, string][] = [];
    for (const key of keys) {
      const reviewed = own(prev, key);
      const legacy = src.entries.get(key)?.[lang];
      if (filled(reviewed)) rows.push([key, reviewed]);
      else if (filled(legacy)) rows.push([key, legacy]);
    }
    // fromEntries defines own properties, so "__proto__" stays a plain key.
    bundles.set(lang, Object.fromEntries(rows));
    const translated = rows.length;
    report.push({ lang, translated, missing: keys.length - translated, total: keys.length });
  }
  return { bundles, report };
}

export function formatReport(report: LangReport[]): string[] {
  return report.map(
    (r) => `${r.lang}  translated=${r.translated} missing=${r.missing} total=${r.total}`,
  );
}

function readBundle(file: string): Bundle {
  const data: unknown = JSON.parse(readFileSync(file, 'utf8'));
  if (!isObject(data)) throw new Error(`${file}: expected a JSON object`);
  for (const [k, v] of Object.entries(data)) {
    if (typeof v !== 'string') throw new Error(`${file}.${k}: expected a string`);
  }
  return Object.fromEntries(Object.entries(data)) as Bundle;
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
      if (v === undefined || v.startsWith('--')) return usage(io);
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
    const ph = src.placeholders;
    io.log(
      `placeholders: normalised=${ph.normalised} ambiguous=${ph.ambiguous} mismatched=${ph.mismatched}`,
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
