// SPDX-License-Identifier: GPL-3.0-or-later
// Bump MapX 2.0 versions across Cargo.toml, Cargo.lock, package.json,
// web/package.json and charts/mapx/Chart.yaml, commit, tag, and optionally push.
//
// Usage:
//   npm run release                      Auto-bump (stays in alpha while in alpha)
//   npm run release -- alpha|beta|rc     Bump or switch prerelease channel
//   npm run release -- patch|minor|major Bump stable SemVer
//   npm run release -- 2.0.0-alpha.5     Set an explicit version
//   npm run release -- --dry-run         Preview without writing or committing
//   npm run release -- --push            Also push main and the new tag to origin
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export type Semver = {
  major: number;
  minor: number;
  patch: number;
  preTag?: string;
  preNum?: number;
};

const SEMVER_RE = /^v?(\d+)\.(\d+)\.(\d+)(?:-([a-zA-Z0-9]+)\.(\d+))?$/;

export function parseSemver(raw: string): Semver {
  const m = SEMVER_RE.exec(raw.trim());
  if (!m) {
    throw new Error(`Invalid SemVer version: "${raw}"`);
  }
  const major = Number(m[1]);
  const minor = Number(m[2]);
  const patch = Number(m[3]);
  if (m[4] !== undefined && m[5] !== undefined) {
    return { major, minor, patch, preTag: m[4], preNum: Number(m[5]) };
  }
  return { major, minor, patch };
}

export function formatSemver(v: Semver): string {
  const base = `${v.major}.${v.minor}.${v.patch}`;
  return v.preTag !== undefined && v.preNum !== undefined
    ? `${base}-${v.preTag}.${v.preNum}`
    : base;
}

export function nextVersion(currentRaw: string, bumpArg?: string): string {
  const cur = parseSemver(currentRaw);
  const bump = bumpArg?.trim();

  if (!bump) {
    if (cur.major < 2) return '2.0.0-alpha.1';
    if (cur.preTag !== undefined && cur.preNum !== undefined) {
      return formatSemver({ ...cur, preNum: cur.preNum + 1 });
    }
    return formatSemver({ major: cur.major, minor: cur.minor, patch: cur.patch + 1 });
  }

  if (bump === 'alpha' || bump === 'beta' || bump === 'rc') {
    if (cur.major < 2) return `2.0.0-${bump}.1`;
    if (cur.preTag === bump && cur.preNum !== undefined) {
      return formatSemver({ ...cur, preNum: cur.preNum + 1 });
    }
    if (cur.preTag !== undefined) {
      return formatSemver({
        major: cur.major,
        minor: cur.minor,
        patch: cur.patch,
        preTag: bump,
        preNum: 1,
      });
    }
    return formatSemver({
      major: cur.major,
      minor: cur.minor,
      patch: cur.patch + 1,
      preTag: bump,
      preNum: 1,
    });
  }

  if (bump === 'major') {
    return formatSemver({ major: cur.major + 1, minor: 0, patch: 0 });
  }
  if (bump === 'minor') {
    return formatSemver({ major: cur.major, minor: cur.minor + 1, patch: 0 });
  }
  if (bump === 'patch') {
    if (cur.preTag !== undefined) {
      return formatSemver({ major: cur.major, minor: cur.minor, patch: cur.patch });
    }
    return formatSemver({ major: cur.major, minor: cur.minor, patch: cur.patch + 1 });
  }

  // Explicit version (e.g. "2.0.0-alpha.5" or "v2.0.0").
  return formatSemver(parseSemver(bump));
}

export function readWorkspaceVersion(cargoToml: string): string {
  const m = /^\[workspace\.package\][\s\S]*?^version\s*=\s*"([^"]+)"/m.exec(cargoToml);
  if (!m) {
    throw new Error('Could not find [workspace.package] version in Cargo.toml');
  }
  return m[1];
}

export function updateCargoToml(src: string, version: string): string {
  const re = /(^\[workspace\.package\][\s\S]*?^version\s*=\s*")([^"]+)(")/m;
  if (!re.test(src)) {
    throw new Error('Could not update [workspace.package] version in Cargo.toml');
  }
  return src.replace(re, `$1${version}$3`);
}

export function updatePackageJson(src: string, version: string): string {
  const versionRe = /^(\s*"version"\s*:\s*")([^"]+)(")/m;
  if (versionRe.test(src)) {
    return src.replace(versionRe, `$1${version}$3`);
  }
  const nameRe = /^(\s*"name"\s*:\s*"[^"]+",\n)/m;
  if (!nameRe.test(src)) {
    throw new Error('Could not find "name" or "version" field in package.json');
  }
  return src.replace(nameRe, `$1  "version": "${version}",\n`);
}

export function updateChartYaml(src: string, version: string): string {
  const verRe = /^(version:\s*).+$/m;
  const appRe = /^(appVersion:\s*).+$/m;
  if (!verRe.test(src) || !appRe.test(src)) {
    throw new Error('Could not find version/appVersion in charts/mapx/Chart.yaml');
  }
  return src.replace(verRe, `$1${version}`).replace(appRe, `$1"${version}"`);
}

function run(cmd: string, args: string[], cwd: string): string {
  return execFileSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function main(): void {
  const args = process.argv.slice(2);
  let dryRun = false;
  let push = false;
  let bumpArg: string | undefined;

  for (const arg of args) {
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--push') {
      push = true;
    } else if (arg === '-h' || arg === '--help') {
      console.log(
        'Usage: node scripts/release.mts [alpha|beta|rc|patch|minor|major|<semver>] [--dry-run] [--push]',
      );
      return;
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown flag: ${arg}`);
    } else if (!bumpArg) {
      bumpArg = arg;
    } else {
      throw new Error(`Unexpected argument: ${arg}`);
    }
  }

  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const cargoPath = resolve(root, 'Cargo.toml');
  const rootPkgPath = resolve(root, 'package.json');
  const webPkgPath = resolve(root, 'web/package.json');
  const chartPath = resolve(root, 'charts/mapx/Chart.yaml');

  const cargoSrc = readFileSync(cargoPath, 'utf8');
  const current = readWorkspaceVersion(cargoSrc);
  const next = nextVersion(current, bumpArg);
  const tag = `v${next}`;

  if (!dryRun) {
    const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], root);
    if (branch !== 'main') {
      throw new Error(`Refusing to release from branch "${branch}" (switch to main first)`);
    }
    const dirty = run('git', ['status', '--porcelain'], root);
    if (dirty) {
      throw new Error('Working tree is not clean; commit or stash changes before releasing');
    }
  }

  const existingTag = run('git', ['tag', '-l', tag], root);
  if (existingTag === tag) {
    throw new Error(`Git tag ${tag} already exists`);
  }

  console.log(`Release: ${current} -> ${next} (tag ${tag})`);
  if (dryRun) {
    console.log(
      'Dry run: would update Cargo.toml, Cargo.lock, package.json, web/package.json, charts/mapx/Chart.yaml',
    );
    return;
  }

  writeFileSync(cargoPath, updateCargoToml(cargoSrc, next));
  writeFileSync(rootPkgPath, updatePackageJson(readFileSync(rootPkgPath, 'utf8'), next));
  writeFileSync(webPkgPath, updatePackageJson(readFileSync(webPkgPath, 'utf8'), next));
  writeFileSync(chartPath, updateChartYaml(readFileSync(chartPath, 'utf8'), next));

  // Refresh workspace package versions in Cargo.lock without touching dependencies.
  execFileSync('cargo', ['update', '--workspace', '--offline'], { cwd: root, stdio: 'inherit' });

  const files = [
    'Cargo.toml',
    'Cargo.lock',
    'package.json',
    'web/package.json',
    'charts/mapx/Chart.yaml',
  ];
  execFileSync('git', ['add', ...files], { cwd: root, stdio: 'inherit' });
  execFileSync('git', ['commit', '-m', `chore(release): ${tag}`], { cwd: root, stdio: 'inherit' });
  execFileSync('git', ['tag', '-a', tag, '-m', tag], { cwd: root, stdio: 'inherit' });

  if (push) {
    execFileSync('git', ['push', 'origin', 'main', '--follow-tags'], {
      cwd: root,
      stdio: 'inherit',
    });
  } else {
    console.log(`Created commit and tag ${tag}. Push with:\n  git push origin main --follow-tags`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
