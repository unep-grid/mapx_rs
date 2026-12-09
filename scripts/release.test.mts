// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  nextVersion,
  parseSemver,
  readWorkspaceVersion,
  updateCargoToml,
  updateChartYaml,
  updatePackageJson,
} from './release.mts';

test('parseSemver parses stable and prerelease versions', () => {
  assert.deepEqual(parseSemver('2.0.0'), { major: 2, minor: 0, patch: 0 });
  assert.deepEqual(parseSemver('v2.0.0-alpha.3'), {
    major: 2,
    minor: 0,
    patch: 0,
    preTag: 'alpha',
    preNum: 3,
  });
  assert.throws(() => parseSemver('not-a-version'));
});

test('nextVersion stays on alpha by default during 2.0 alpha cycle', () => {
  assert.equal(nextVersion('0.1.0'), '2.0.0-alpha.1');
  assert.equal(nextVersion('0.1.0', 'alpha'), '2.0.0-alpha.1');
  assert.equal(nextVersion('2.0.0-alpha.1'), '2.0.0-alpha.2');
  assert.equal(nextVersion('2.0.0-alpha.9', 'alpha'), '2.0.0-alpha.10');
});

test('nextVersion switches channels and graduates to stable', () => {
  assert.equal(nextVersion('2.0.0-alpha.3', 'beta'), '2.0.0-beta.1');
  assert.equal(nextVersion('2.0.0-beta.2', 'rc'), '2.0.0-rc.1');
  assert.equal(nextVersion('2.0.0-rc.1', 'patch'), '2.0.0');
  assert.equal(nextVersion('2.0.0'), '2.0.1');
  assert.equal(nextVersion('2.0.0', 'minor'), '2.1.0');
  assert.equal(nextVersion('2.0.0', 'major'), '3.0.0');
  assert.equal(nextVersion('2.0.0', 'alpha'), '2.0.1-alpha.1');
  assert.equal(nextVersion('2.0.0-alpha.1', 'v2.0.0-alpha.9'), '2.0.0-alpha.9');
});

test('file updaters rewrite Cargo.toml, package.json and Chart.yaml', () => {
  const cargo = `[workspace]\nresolver = "3"\n\n[workspace.package]\nversion = "0.1.0"\nedition = "2024"\n`;
  assert.equal(readWorkspaceVersion(cargo), '0.1.0');
  assert.match(updateCargoToml(cargo, '2.0.0-alpha.1'), /version = "2\.0\.0-alpha\.1"/);

  const rootPkg = `{\n  "name": "mapx",\n  "private": true,\n  "license": "GPL-3.0-or-later"\n}\n`;
  assert.match(updatePackageJson(rootPkg, '2.0.0-alpha.1'), /"version": "2\.0\.0-alpha\.1",/);

  const webPkg = `{\n  "name": "@mapx/web",\n  "version": "0.1.0"\n}\n`;
  assert.match(updatePackageJson(webPkg, '2.0.0-alpha.1'), /"version": "2\.0\.0-alpha\.1"/);

  const chart = `apiVersion: v2\nname: mapx\nversion: 0.1.0\nappVersion: "2.0.0-alpha.1"\n`;
  const updatedChart = updateChartYaml(chart, '2.0.0-alpha.2');
  assert.match(updatedChart, /^version: 2\.0\.0-alpha\.2$/m);
  assert.match(updatedChart, /^appVersion: "2\.0\.0-alpha\.2"$/m);
});
