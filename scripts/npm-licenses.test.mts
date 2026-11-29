// SPDX-License-Identifier: GPL-3.0-or-later
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  auditLock,
  licenceAllowed,
  POLICY,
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
    '': { name: 'root', license: 'GPL-3.0-or-later', workspaces: ['web'] },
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
  const { text: out, missing } = renderNotices(
    '# Head\n',
    [
      { name: 'react', version: '19.0.0', license: 'MIT', path: 'node_modules/react' },
      { name: '@scope/pkg', version: '1.0.0', license: 'ISC', path: 'node_modules/@scope/pkg' },
      { name: 'bare', version: '1.0.0', license: 'MIT', path: 'node_modules/bare' },
    ],
    (p) => texts[p.path],
  );
  assert.ok(out.startsWith('# Head\n\n## npm packages in the web build\n'));
  assert.ok(out.endsWith('\n') && !out.endsWith('\n\n'));
  assert.ok(!out.includes('\r'));
  const order = ['### @scope/pkg 1.0.0', '### bare 1.0.0', '### react 19.0.0'].map((h) =>
    out.indexOf(h),
  );
  assert.deepEqual(
    [...order].sort((a, b) => a - b),
    order,
  );
  assert.ok(order.every((i) => i > 0));
  assert.ok(out.includes('````\nhas ``` inside\n````'));
  assert.ok(out.includes('```\nMIT License\n\nCopyright Meta\n```'));
  assert.deepEqual(missing, ['bare@1.0.0']);
});

test('licenceAllowed rejects malformed ids in any branch', () => {
  assert.equal(licenceAllowed('MIT OR License Bogus', ['MIT']), false);
  assert.equal(licenceAllowed('MIT OR ', ['MIT']), false);
  assert.equal(licenceAllowed('Apache-2.0 WITH LLVM-exception OR MIT', ['MIT']), true);
});

test('auditLock refuses links and paths outside the declared workspaces', () => {
  const ext: Lockfile = {
    packages: {
      '': { workspaces: ['web'] },
      web: { license: 'GPL-3.0-or-later' },
      'node_modules/ext': { resolved: '../ext', link: true },
      '../ext': { name: 'ext', version: '1.0.0', license: 'MIT' },
    },
  };
  assert.deepEqual(auditLock(ext, policy).problems, [
    '../ext: package outside node_modules and the workspaces',
    'node_modules/ext: link to ../ext outside the workspaces',
  ]);
});

test('auditLock compares the lockfile with the installed manifests', () => {
  const two: Lockfile = {
    packages: {
      'node_modules/a': { version: '1.0.0', license: 'MIT' },
      'node_modules/b': { version: '1.0.0', license: 'MIT' },
      'node_modules/c': { version: '1.0.0', license: 'MIT', dev: true },
      'node_modules/d': { version: '1.0.0', license: 'MIT', dev: true },
    },
  };
  const installed: Record<string, { license?: string }> = {
    'node_modules/a': { license: 'MIT' },
    'node_modules/c': { license: 'SSPL-1.0' },
  };
  assert.deepEqual(auditLock(two, policy, (p) => installed[p]).problems, [
    'b@1.0.0 (production): not installed; run npm ci',
    'c@1.0.0 (dev): lockfile says MIT, installed package says SSPL-1.0',
  ]);
});

test('auditLock: a scoped licence is allowed only under its name prefix', () => {
  const scopedPolicy = { prod: ['MIT'], devOnly: [], scoped: { 'OFL-1.1': ['@fontsource/'] } };
  const fonts: Lockfile = {
    packages: {
      'node_modules/@fontsource/noto-sans': { version: '5.3.0', license: 'OFL-1.1' },
      'node_modules/some-font-tool': { version: '1.0.0', license: 'OFL-1.1' },
    },
  };
  const { problems, prod } = auditLock(fonts, scopedPolicy);
  assert.deepEqual(problems, ['some-font-tool@1.0.0 (production): OFL-1.1']);
  assert.deepEqual(
    prod.map((p) => p.name),
    ['@fontsource/noto-sans'],
  );
});

test('POLICY admits the OFL only for @fontsource packages', () => {
  assert.ok(!POLICY.prod.includes('OFL-1.1'));
  assert.deepEqual(POLICY.scoped?.['OFL-1.1'], ['@fontsource/']);
});
