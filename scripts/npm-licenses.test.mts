// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  auditLock,
  licenceAllowed,
  renderNotices,
  type Lockfile,
  type Policy,
} from './npm-licenses.mts';

const policy: Policy = {
  prod: ['MIT', 'Apache-2.0', 'ISC'],
  devOnly: ['CC-BY-4.0'],
};

test('licenceAllowed accepts a plain allowed id', () => {
  assert.equal(licenceAllowed('MIT', ['MIT']), true);
  assert.equal(licenceAllowed('GPL-2.0-only', ['MIT']), false);
});

test('licenceAllowed: OR needs one allowed branch, AND needs all', () => {
  assert.equal(licenceAllowed('(MIT OR GPL-2.0-only)', ['MIT']), true);
  assert.equal(licenceAllowed('GPL-2.0-only OR SSPL-1.0', ['MIT']), false);
  assert.equal(licenceAllowed('MIT AND ISC', ['MIT', 'ISC']), true);
  assert.equal(licenceAllowed('MIT AND SSPL-1.0', ['MIT']), false);
});

test('licenceAllowed: mixed or nested expressions only match verbatim', () => {
  const expr = '(MIT OR Apache-2.0) AND ISC';
  assert.equal(licenceAllowed(expr, ['MIT', 'Apache-2.0', 'ISC']), false);
  assert.equal(licenceAllowed(expr, [expr]), true);
});

test('licenceAllowed rejects missing or empty licences', () => {
  assert.equal(licenceAllowed(undefined, ['MIT']), false);
  assert.equal(licenceAllowed('', ['MIT']), false);
  assert.equal(licenceAllowed('UNLICENSED', ['MIT']), false);
});

const lock: Lockfile = {
  packages: {
    '': { name: 'root', license: 'GPL-3.0-or-later' },
    web: { name: '@mapx/web', license: 'GPL-3.0-or-later' },
    'node_modules/@mapx/web': { resolved: 'web', link: true },
    'node_modules/react': { version: '19.0.0', license: 'MIT' },
    'node_modules/@scope/pkg': { version: '1.0.0', license: 'ISC' },
    'node_modules/a/node_modules/react': { version: '18.0.0', license: 'MIT' },
    'node_modules/alias': { name: 'real-name', version: '2.0.0', license: 'MIT' },
    'node_modules/caniuse-lite': { version: '1.0.0', license: 'CC-BY-4.0', dev: true },
    'node_modules/opt': { version: '1.0.0', license: 'MIT', devOptional: true },
  },
};

test('auditLock lists production packages with resolved names', () => {
  const { problems, prod } = auditLock(lock, policy);
  assert.deepEqual(problems, []);
  assert.deepEqual(
    prod.map((p) => `${p.name}@${p.version}`),
    ['@scope/pkg@1.0.0', 'opt@1.0.0', 'react@18.0.0', 'react@19.0.0', 'real-name@2.0.0'],
  );
  assert.equal(prod.find((p) => p.name === '@scope/pkg')?.path, 'node_modules/@scope/pkg');
});

test('auditLock skips workspaces and links but not their dependencies', () => {
  const { prod } = auditLock(lock, policy);
  assert.ok(!prod.some((p) => p.name === '@mapx/web' || p.name === 'root'));
});

test('auditLock: dev-only licences are refused in production', () => {
  const bad: Lockfile = {
    packages: {
      'node_modules/data': { version: '1.0.0', license: 'CC-BY-4.0' },
      'node_modules/gpl2': { version: '1.0.0', license: 'GPL-2.0-only', dev: true },
      'node_modules/none': { version: '1.0.0' },
    },
  };
  const { problems } = auditLock(bad, policy);
  assert.deepEqual(problems, [
    'data@1.0.0 (production): CC-BY-4.0',
    'gpl2@1.0.0 (dev): GPL-2.0-only',
    'none@1.0.0 (production): no licence',
  ]);
});

test('renderNotices is deterministic and fences licence text safely', () => {
  const texts: Record<string, string> = {
    'node_modules/react': 'MIT License\r\n\r\nCopyright Meta\r\n',
    'node_modules/@scope/pkg': 'has ``` inside',
  };
  const out = renderNotices(
    '# Head\n',
    [
      { name: 'react', version: '19.0.0', license: 'MIT', path: 'node_modules/react' },
      { name: '@scope/pkg', version: '1.0.0', license: 'ISC', path: 'node_modules/@scope/pkg' },
      { name: 'bare', version: '1.0.0', license: 'MIT', path: 'node_modules/bare' },
    ],
    (path) => texts[path],
  );
  assert.ok(out.startsWith('# Head\n\n## npm packages in the web build\n'));
  assert.ok(out.endsWith('\n') && !out.endsWith('\n\n'));
  assert.ok(!out.includes('\r'));
  const order = ['### @scope/pkg 1.0.0', '### bare 1.0.0', '### react 19.0.0'].map((h) =>
    out.indexOf(h),
  );
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  assert.ok(order.every((i) => i > 0));
  assert.ok(out.includes('````\nhas ``` inside\n````'));
  assert.ok(out.includes('```\nMIT License\n\nCopyright Meta\n```'));
  assert.ok(out.includes('No licence file is shipped in the package'));
});
