// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkChunks, eagerScripts, run, type Build, type Bundle } from './i18n-chunks.mts';

const english = { brand: 'MapX', btn_language: 'Language' };
const bundles = new Map<string, Bundle>([
  ['fr', { brand: 'MapX', btn_language: 'Langue' }],
  ['ar', { btn_language: 'لغة' }],
]);
const html =
  '<script type="module" crossorigin src="/assets/index-A1.js"></script>' +
  '<link rel="modulepreload" crossorigin href="/assets/shared-B2.js">';

function build(assets: Record<string, string>): Build {
  return { html, assets: new Map(Object.entries(assets)), english, bundles };
}

const good = {
  'index-A1.js': 'var e={brand:`MapX`,btn_language:`Language`};',
  'shared-B2.js': 'export const x=1;',
  'fr-C3.js': 'var e={brand:`MapX`,btn_language:`Langue`};export{e as default};',
  'ar-D4.js': 'var e={btn_language:`\\u0644\\u063a\\u0629`};export{e as default};',
};

test('eagerScripts lists the entry script and module preloads', () => {
  assert.deepEqual(eagerScripts(html), ['index-A1.js', 'shared-B2.js']);
});

test('checkChunks accepts one lazy chunk per language holding its own texts', () => {
  assert.deepEqual(checkChunks(build(good)), []);
});

test('checkChunks rejects locale text in an eagerly loaded chunk', () => {
  const errors = checkChunks(build({ ...good, 'shared-B2.js': 'const fr={a:"Langue"}' }));
  assert.deepEqual(errors, ['fr: text "Langue" is in eager chunk shared-B2.js']);
});

test('checkChunks ignores coincidences: substrings of other texts and very short words', () => {
  const coincidental = new Map<string, Bundle>([
    ['fr', { btn_language: 'Langue', a: 'sur', b: 'Transport' }],
    ['ar', { btn_language: 'لغة' }],
  ]);
  const eager = 'var e={t:`Transportation`,u:`sur`,v:`Langues anciennes`};';
  const errors = checkChunks({
    ...build({ ...good, 'index-A1.js': eager }),
    bundles: coincidental,
  });
  assert.deepEqual(errors, []);
});

test('checkChunks rejects a missing, duplicated or empty language chunk', () => {
  const { 'ar-D4.js': _ar, ...noAr } = good;
  assert.deepEqual(checkChunks(build(noAr)), ['ar: expected 1 chunk, found 0']);
  assert.deepEqual(checkChunks(build({ ...good, 'fr-Z9.js': '' })), [
    'fr: expected 1 chunk, found 2',
  ]);
  assert.deepEqual(checkChunks(build({ ...good, 'ar-D4.js': 'export default {}' })), [
    'ar: chunk ar-D4.js holds none of its texts',
  ]);
});

test('checkChunks rejects a build without an entry script', () => {
  assert.deepEqual(checkChunks({ ...build(good), html: '<p></p>' }), [
    'index.html: no module script',
  ]);
});

test('run reads a dist folder and the locale bundles', () => {
  const root = mkdtempSync(join(tmpdir(), 'mapx-chunks-'));
  const dist = join(root, 'dist');
  const locales = join(root, 'locales');
  mkdirSync(join(dist, 'assets'), { recursive: true });
  mkdirSync(locales);
  writeFileSync(join(dist, 'index.html'), html);
  for (const [name, text] of Object.entries(good)) writeFileSync(join(dist, 'assets', name), text);
  writeFileSync(join(locales, 'en.json'), JSON.stringify(english));
  for (const [lang, b] of bundles) writeFileSync(join(locales, `${lang}.json`), JSON.stringify(b));
  const out: string[] = [];
  const io = { log: (l: string) => out.push(l), error: (l: string) => out.push(l) };
  assert.equal(run([dist, locales], io), 0, out.join('\n'));
  assert.deepEqual(out, ['i18n-chunks: 2 lazy language chunks, no locale text in 2 eager chunks']);
  writeFileSync(join(dist, 'assets', 'index-A1.js'), 'x="Langue"');
  assert.equal(run([dist, locales], io), 1);
});
