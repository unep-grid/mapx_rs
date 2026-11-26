// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildBundles, formatReport, parseEntries, readSource, run, type Bundle } from './i18n-import.mts';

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
  writeFileSync(join(dir, '_built', 'dict_full.json'), JSON.stringify([{ id: 'brand', en: 'Other' }]));
  return dir;
}

function captureRun(argv: string[]): { code: number; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  const code = run(argv, { log: (l) => out.push(l), error: (l) => err.push(l) });
  return { code, out, err };
}

test('parseEntries reads ids and language texts, rejects bad shapes', () => {
  const dict = parseEntries(main, 'dict_main.json');
  assert.deepEqual(dict.get('btn_language'), { en: 'Language', fr: 'Langue', ar: '' });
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
  assert.deepEqual(bundles.get('en'), { app_new_key: 'New', brand: 'MapX', btn_language: 'Language' });
  assert.deepEqual(bundles.get('fr'), { brand: 'MapX', btn_language: 'Langue (revue)' });
  assert.deepEqual(bundles.get('de'), {});
  const fr = report.find((r) => r.lang === 'fr');
  assert.deepEqual(fr, { lang: 'fr', translated: 2, missing: 1, total: 3 });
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
