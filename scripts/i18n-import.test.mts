// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildBundles,
  formatReport,
  parseEntries,
  readSource,
  run,
  type Bundle,
} from './i18n-import.mts';

// Tiny synthetic fixture in the legacy shape: arrays of {id, <lang>: text}.
const main = [
  { id: 'brand', en: 'MapX', fr: 'MapX', ar: 'MapX', de: '' },
  { id: 'btn_language', en: 'Language', fr: ' Langue  ', ar: '' },
];
const views = [{ id: 'view_title', en: 'Title', fr: ' ', de: 'Titel' }];

function fixtureDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'mapx-i18n-'));
  writeFileSync(join(dir, 'dict_main.json'), JSON.stringify(main));
  writeFileSync(join(dir, 'dict_views.json'), JSON.stringify(views));
  writeFileSync(join(dir, 'notes.txt'), 'not a dictionary');
  mkdirSync(join(dir, '_built'));
  writeFileSync(
    join(dir, '_built', 'dict_full.json'),
    JSON.stringify([{ id: 'brand', en: 'Other' }]),
  );
  return dir;
}

function captureRun(argv: string[]): { code: number; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  const code = run(argv, { log: (l) => out.push(l), error: (l) => err.push(l) });
  return { code, out, err };
}

test('parseEntries reads ids and language texts, rejects bad shapes', () => {
  const rows = parseEntries(main, 'dict_main.json');
  assert.deepEqual(rows[1], ['btn_language', { en: 'Language', fr: 'Langue', ar: '' }]);
  assert.throws(() => parseEntries({ id: 'x' }, 'f.json'), /array/);
  assert.throws(() => parseEntries([{ en: 'no id' }], 'f.json'), /id/);
  assert.throws(() => parseEntries([{ id: 'x', en: 3 }], 'f.json'), /string/);
  assert.throws(() => parseEntries([{ id: 'x', EN_us: 'a' }], 'f.json'), /language/);
});

test('readSource merges top-level dict_*.json of a directory, ignoring subfolders', () => {
  const src = readSource(fixtureDir());
  assert.equal(src.files, 2);
  assert.deepEqual([...src.entries.keys()].sort(), ['brand', 'btn_language', 'view_title']);
  assert.equal(src.entries.get('brand')?.en, 'MapX');
  assert.deepEqual(src.languages, ['en', 'ar', 'de', 'fr']);
});

test('readSource merges per-language files by id and counts conflicts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mapx-i18n-'));
  writeFileSync(join(dir, 'dict_en.json'), JSON.stringify([{ id: 'a', en: 'A' }]));
  writeFileSync(join(dir, 'dict_fr.json'), JSON.stringify([{ id: 'a', fr: 'Â', en: 'B' }]));
  const src = readSource(dir);
  assert.deepEqual(src.entries.get('a'), { en: 'A', fr: 'Â' });
  assert.equal(src.conflicts, 1);
  const file = readSource(join(dir, 'dict_fr.json'));
  assert.equal(file.files, 1);
});

test('readSource merges duplicate ids within one file like ids across files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mapx-i18n-'));
  const rows = [
    { id: 'a', en: 'A' },
    { id: 'a', fr: 'Â', en: '' },
    { id: 'a', fr: 'Autre' },
  ];
  writeFileSync(join(dir, 'dict_dup.json'), JSON.stringify(rows));
  const src = readSource(dir);
  assert.deepEqual(src.entries.get('a'), { en: 'A', fr: 'Â' });
  assert.equal(src.conflicts, 1);
});

test('readSource turns legacy %s into positional {{n}} and drops unusable placeholders', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mapx-i18n-'));
  const rows = [
    { id: 'join', en: 'Join %s ( %s )', fr: 'Rejoindre %s ( %s )', es: 'Unirse %s' },
    { id: 'mixed', en: 'Copy %s to {{0}}', fr: 'Copier' },
    { id: 'named', en: 'Hello {{name}}', fr: 'Bonjour {{nom}}', de: 'Hallo {{name}}' },
  ];
  writeFileSync(join(dir, 'dict_ph.json'), JSON.stringify(rows));
  const src = readSource(dir);
  assert.deepEqual(src.entries.get('join'), {
    en: 'Join {{0}} ( {{1}} )',
    fr: 'Rejoindre {{0}} ( {{1}} )',
  });
  assert.deepEqual(src.entries.get('mixed'), { fr: 'Copier' });
  assert.deepEqual(src.entries.get('named'), { en: 'Hello {{name}}', de: 'Hallo {{name}}' });
  assert.deepEqual(src.placeholders, { normalised: 3, ambiguous: 1, mismatched: 2 });
});

test('ids named like Object.prototype members survive a round trip', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mapx-i18n-'));
  const out = mkdtempSync(join(tmpdir(), 'mapx-i18n-out-'));
  writeFileSync(
    join(dir, 'dict_proto.json'),
    '[{"id":"constructor","en":"Builder"},{"id":"__proto__","en":"Proto","fr":"Proto fr"}]',
  );
  writeFileSync(join(out, 'fr.json'), '{"constructor":"Constructeur","__proto__":"Déjà"}');
  const res = captureRun([dir, '--out', out]);
  assert.equal(res.code, 0, res.err.join('\n'));
  const en: unknown = JSON.parse(readFileSync(join(out, 'en.json'), 'utf8'));
  const fr: unknown = JSON.parse(readFileSync(join(out, 'fr.json'), 'utf8'));
  assert.deepEqual(Object.entries(en as object), [
    ['__proto__', 'Proto'],
    ['constructor', 'Builder'],
  ]);
  assert.deepEqual(Object.entries(fr as object), [
    ['__proto__', 'Déjà'],
    ['constructor', 'Constructeur'],
  ]);
});

test('buildBundles: full import keeps non-empty texts and counts missing per language', () => {
  const src = readSource(fixtureDir());
  const { bundles, report } = buildBundles(src);
  assert.deepEqual(bundles.get('fr'), { brand: 'MapX', btn_language: 'Langue' });
  assert.deepEqual(bundles.get('de'), { view_title: 'Titel' });
  assert.deepEqual(
    report.map((r) => [r.lang, r.translated, r.missing]),
    [
      ['en', 3, 0],
      ['ar', 1, 2],
      ['de', 1, 2],
      ['fr', 2, 1],
    ],
  );
});

test('buildBundles with keys: only those keys, existing texts win, legacy fills gaps', () => {
  const src = readSource(fixtureDir());
  const keys = ['brand', 'btn_language', 'app_new_key'];
  const existing = new Map<string, Bundle>([
    ['en', { brand: 'MapX', btn_language: 'Language', app_new_key: 'New', stale: 'x' }],
    ['fr', { btn_language: 'Langue (revue)' }],
  ]);
  const { bundles, report } = buildBundles(src, { keys, existing });
  assert.deepEqual(bundles.get('en'), {
    app_new_key: 'New',
    brand: 'MapX',
    btn_language: 'Language',
  });
  assert.deepEqual(bundles.get('fr'), { brand: 'MapX', btn_language: 'Langue (revue)' });
  assert.deepEqual(bundles.get('de'), {});
  const fr = report.find((r) => r.lang === 'fr');
  assert.deepEqual(fr, { lang: 'fr', translated: 2, missing: 1, total: 3 });
});

test('buildBundles without keys keeps existing keys absent from the source', () => {
  const src = readSource(fixtureDir());
  const existing = new Map<string, Bundle>([['en', { app_reviewed: 'Reviewed' }]]);
  const { bundles, report } = buildBundles(src, { existing });
  assert.equal(bundles.get('en')?.app_reviewed, 'Reviewed');
  assert.deepEqual(
    report.find((r) => r.lang === 'en'),
    { lang: 'en', translated: 4, missing: 0, total: 4 },
  );
  assert.deepEqual(
    report.find((r) => r.lang === 'fr'),
    { lang: 'fr', translated: 2, missing: 2, total: 4 },
  );
});

test('run without --keys into a filled folder never drops reviewed keys', () => {
  const out = mkdtempSync(join(tmpdir(), 'mapx-i18n-out-'));
  writeFileSync(join(out, 'en.json'), JSON.stringify({ app_reviewed: 'Reviewed', brand: 'MapX' }));
  const one = mkdtempSync(join(tmpdir(), 'mapx-i18n-'));
  writeFileSync(join(one, 'dict_one.json'), JSON.stringify([{ id: 'view_title', en: 'Title' }]));
  assert.equal(captureRun([one, '--out', out]).code, 0);
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'en.json'), 'utf8')), {
    app_reviewed: 'Reviewed',
    brand: 'MapX',
    view_title: 'Title',
  });
});

test('formatReport prints one summary line per language', () => {
  const lines = formatReport([{ lang: 'fr', translated: 2, missing: 1, total: 3 }]);
  assert.deepEqual(lines, ['fr  translated=2 missing=1 total=3']);
});

test('run writes sorted per-language bundles and reports counts', () => {
  const out = mkdtempSync(join(tmpdir(), 'mapx-i18n-out-'));
  const res = captureRun([fixtureDir(), '--out', out]);
  assert.equal(res.code, 0, res.err.join('\n'));
  assert.match(res.out[0] ?? '', /3 keys, 4 languages, 2 files/);
  assert.ok(res.out.includes('fr  translated=2 missing=1 total=3'));
  const fr = readFileSync(join(out, 'fr.json'), 'utf8');
  assert.equal(fr, '{\n  "brand": "MapX",\n  "btn_language": "Langue"\n}\n');
});

test('run --keys limits bundles to the keys of the given bundle', () => {
  const out = mkdtempSync(join(tmpdir(), 'mapx-i18n-out-'));
  writeFileSync(join(out, 'en.json'), JSON.stringify({ brand: 'MapX', app_only: 'Only here' }));
  const res = captureRun([fixtureDir(), '--out', out, '--keys', join(out, 'en.json')]);
  assert.equal(res.code, 0, res.err.join('\n'));
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'en.json'), 'utf8')), {
    app_only: 'Only here',
    brand: 'MapX',
  });
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'fr.json'), 'utf8')), { brand: 'MapX' });
  assert.ok(res.out.includes('fr  translated=1 missing=1 total=2'));
});

test('run without --out only reports; bad arguments fail with usage', () => {
  const res = captureRun([fixtureDir()]);
  assert.equal(res.code, 0);
  assert.ok(res.out.some((l) => l.startsWith('en  translated=3')));
  assert.equal(captureRun([]).code, 2);
  assert.equal(captureRun([fixtureDir(), '--bogus']).code, 2);
  assert.equal(captureRun(['/does/not/exist']).code, 1);
});

test('an option where a value is expected is a usage error and writes nothing', () => {
  const out = mkdtempSync(join(tmpdir(), 'mapx-i18n-out-'));
  const keys = join(out, 'en.json');
  writeFileSync(keys, '{"brand":"MapX"}');
  assert.equal(captureRun([fixtureDir(), '--out', '--keys', keys]).code, 2);
  assert.equal(captureRun([fixtureDir(), '--out', out, '--keys', '--out']).code, 2);
  assert.deepEqual(readdirSync(out), ['en.json']);
  assert.equal(readFileSync(keys, 'utf8'), '{"brand":"MapX"}');
});
