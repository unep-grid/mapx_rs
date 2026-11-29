// SPDX-License-Identifier: GPL-3.0-or-later
// npm licence gate (docs/licensing.md).
//
//   node scripts/npm-licenses.mts           check licences; check notices are current
//   node scripts/npm-licenses.mts --write   regenerate web/public/THIRD_PARTY_NOTICES.md
//
// Licences come from package-lock.json and must match the manifests that
// `npm ci` installed (integrity-checked tarballs). Notices hold the licence
// files of every production package, read from node_modules, so run it after
// `npm ci`. A package that ships no licence file needs a reviewed text in
// scripts/licence-texts/<name>.txt.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface LockEntry {
  name?: string;
  version?: string;
  license?: string;
  resolved?: string;
  link?: boolean;
  dev?: boolean;
  devOptional?: boolean;
  workspaces?: string[];
}

export interface Lockfile {
  packages: Record<string, LockEntry>;
}

export interface Policy {
  /** Licences allowed everywhere, shipped code included. */
  prod: string[];
  /** Licences allowed only for build and test tools that never ship. */
  devOnly: string[];
  /** Licences allowed only for packages whose name starts with one of the prefixes. */
  scoped?: Readonly<Record<string, readonly string[]>>;
}

export interface Package {
  name: string;
  version: string;
  license: string;
  path: string;
}

/** What the installed package declares; undefined when it is not installed. */
export type Installed = (path: string) => { license?: string } | undefined;

/** GPL-3.0-or-later compatible licences. */
export const POLICY: Policy = {
  prod: [
    'MIT',
    'MIT-0',
    'ISC',
    '0BSD',
    'BSD-2-Clause',
    'BSD-3-Clause',
    'Apache-2.0',
    'MPL-2.0',
    'BlueOak-1.0.0',
    'CC0-1.0',
    'Unlicense',
    'Zlib',
  ],
  // caniuse-lite: browser support data read by build tools, not bundled.
  devOnly: ['CC-BY-4.0'],
  // Fonts only: the self-hosted UI fonts (@fontsource/*). The OFL allows
  // bundling fonts with any software; they stay separate works (docs/licensing.md).
  scoped: { 'OFL-1.1': ['@fontsource/'] },
};

/** One SPDX licence id, optionally with an exception: `Apache-2.0 WITH LLVM-exception`. */
const SPDX_TERM = /^[A-Za-z0-9.+-]+( WITH [A-Za-z0-9.+-]+)?$/;

/**
 * True when the SPDX expression is allowed. A flat `A OR B` needs one allowed
 * branch, a flat `A AND B` needs all; every term must be well formed.
 * Anything mixed or nested must appear verbatim in `allow`.
 */
export function licenceAllowed(expr: string | undefined, allow: readonly string[]): boolean {
  if (!expr) return false;
  const e = expr.trim();
  if (allow.includes(e)) return true;
  const inner = /^\([^()]*\)$/.test(e) ? e.slice(1, -1).trim() : e;
  if (/[()]/.test(inner)) return false;
  const hasOr = / OR /.test(inner);
  const hasAnd = / AND /.test(inner);
  if (hasOr && hasAnd) return false;
  const terms = inner.split(hasOr ? ' OR ' : ' AND ');
  if (!terms.every((t) => SPDX_TERM.test(t))) return false;
  const ok = (t: string): boolean => allow.includes(t);
  return hasOr ? terms.some(ok) : terms.every(ok);
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function packageName(path: string, entry: LockEntry): string {
  return entry.name ?? path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
}

/**
 * Checks every locked package against the policy (and, given `installed`,
 * against its installed manifest); lists the production ones.
 */
export function auditLock(
  lock: Lockfile,
  policy: Policy,
  installed?: Installed,
): { problems: string[]; prod: Package[] } {
  const problems: string[] = [];
  const prod: Package[] = [];
  const workspaces = new Set(lock.packages['']?.workspaces ?? []);
  const paths = Object.keys(lock.packages).sort(byCodeUnit);
  for (const path of paths) {
    const entry = lock.packages[path];
    // The root and the declared workspaces are our own code.
    if (path === '' || workspaces.has(path)) continue;
    if (entry.link) {
      if (!workspaces.has(entry.resolved ?? '')) {
        problems.push(`${path}: link to ${entry.resolved ?? '?'} outside the workspaces`);
      }
      continue;
    }
    if (!path.startsWith('node_modules/')) {
      problems.push(`${path}: package outside node_modules and the workspaces`);
      continue;
    }
    const name = packageName(path, entry);
    const version = entry.version ?? '?';
    // devOptional and optional entries count as production: strictest policy.
    const isDev = entry.dev === true;
    const label = `${name}@${version} (${isDev ? 'dev' : 'production'})`;
    const allow = isDev ? [...policy.prod, ...policy.devOnly] : policy.prod;
    const scopedOk = Object.entries(policy.scoped ?? {}).some(
      ([licence, prefixes]) =>
        entry.license === licence && prefixes.some((p) => name.startsWith(p)),
    );
    if (!scopedOk && !licenceAllowed(entry.license, allow)) {
      problems.push(`${label}: ${entry.license || 'no licence'}`);
      continue;
    }
    if (installed) {
      const manifest = installed(path);
      if (!manifest) {
        // Platform-specific dev tools may be absent; shipped code may not.
        if (!isDev) problems.push(`${label}: not installed; run npm ci`);
      } else if (manifest.license !== entry.license) {
        problems.push(
          `${label}: lockfile says ${entry.license}, installed package says ${manifest.license ?? 'nothing'}`,
        );
        continue;
      }
    }
    if (!isDev) prod.push({ name, version, license: entry.license ?? '', path });
  }
  return { problems, prod: sortPackages(prod) };
}

/** Stable order: name (code units), version (numeric), install path. */
function sortPackages(list: readonly Package[]): Package[] {
  return [...list].sort(
    (a, b) =>
      byCodeUnit(a.name, b.name) ||
      a.version.localeCompare(b.version, 'en', { numeric: true }) ||
      byCodeUnit(a.path, b.path),
  );
}

function fence(text: string): string {
  const runs = text.match(/`+/g) ?? [];
  const longest = runs.reduce((n, r) => Math.max(n, r.length), 0);
  return '`'.repeat(Math.max(3, longest + 1));
}

const lf = (s: string): string => s.replace(/\r\n?/g, '\n');

/**
 * Notices file: hand-written head, then the licence text of each production
 * package. `missing` lists the packages without any licence text.
 */
export function renderNotices(
  head: string,
  prod: readonly Package[],
  readLicence: (p: Package) => string | undefined,
): { text: string; missing: string[] } {
  const missing: string[] = [];
  const parts = [
    lf(head).trimEnd(),
    '## npm packages in the web build',
    'Generated by `node scripts/npm-licenses.mts --write` from `package-lock.json`;\n' +
      'do not edit by hand.',
  ];
  for (const p of sortPackages(prod)) {
    const raw = readLicence(p);
    const text = raw === undefined ? '' : lf(raw).trim();
    if (!text) missing.push(`${p.name}@${p.version}`);
    const f = fence(text);
    parts.push(`### ${p.name} ${p.version}\n\nLicence: ${p.license}\n\n${f}\n${text}\n${f}`);
  }
  return { text: `${parts.join('\n\n')}\n`, missing };
}

const LICENCE_FILE = /^(licen[cs]e|copying|notice)([.-].*)?$/i;

/** Licence and notice files of an installed package, LICENSE before NOTICE. */
function readLicenceFiles(root: string, path: string): string | undefined {
  const dir = join(root, path);
  const files = readdirSync(dir)
    .filter((f) => LICENCE_FILE.test(f))
    .sort((a, b) => Number(/^notice/i.test(a)) - Number(/^notice/i.test(b)) || byCodeUnit(a, b));
  if (files.length === 0) return undefined;
  return files.map((f) => readFileSync(join(dir, f), 'utf8').trim()).join('\n\n');
}

function main(argv: readonly string[]): number {
  const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
  const noticesPath = join(root, 'web/public/THIRD_PARTY_NOTICES.md');
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')) as Lockfile;
  const installed: Installed = (path) => {
    const manifest = join(root, path, 'package.json');
    if (!existsSync(manifest)) return undefined;
    return JSON.parse(readFileSync(manifest, 'utf8')) as { license?: string };
  };
  const { problems, prod } = auditLock(lock, POLICY, installed);
  const head = readFileSync(join(root, 'scripts/third-party-head.md'), 'utf8');
  const { text: notices, missing } = renderNotices(head, prod, (p) => {
    const reviewed = join(root, 'scripts/licence-texts', `${p.name.replace('/', '__')}.txt`);
    return (
      readLicenceFiles(root, p.path) ??
      (existsSync(reviewed) ? readFileSync(reviewed, 'utf8') : undefined)
    );
  });
  for (const m of missing) {
    problems.push(`${m} (production): no licence file; add scripts/licence-texts/<name>.txt`);
  }
  if (problems.length > 0) {
    console.log(`npm licences: ${problems.length} problem(s)`);
    for (const p of problems) console.log(`  ${p}`);
    return 1;
  }
  if (argv.includes('--write')) {
    writeFileSync(noticesPath, notices);
    console.log(`npm licences: wrote notices for ${prod.length} production packages`);
    return 0;
  }
  const current = existsSync(noticesPath) ? lf(readFileSync(noticesPath, 'utf8')) : '';
  if (current !== notices) {
    console.log('npm licences: web/public/THIRD_PARTY_NOTICES.md is stale;');
    console.log('  run: node scripts/npm-licenses.mts --write');
    return 1;
  }
  const total = Object.keys(lock.packages).length;
  console.log(`npm licences: ${total} lock entries ok, ${prod.length} production notices current`);
  return 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
