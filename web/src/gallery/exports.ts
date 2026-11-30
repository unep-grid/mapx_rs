// SPDX-License-Identifier: GPL-3.0-or-later
// The public names of a library module, read from its source: declarations
// (`export const|function|class|interface|type|enum`) and export lists
// (`export { a, b as c }`, `export type { T }`, with or without `from`).
// `export default` and `export * from` are refused: they hide names from the
// gallery (entries.test.ts).

const DECLARED =
  /^export (?:declare )?(?:async )?(?:function\*?|const|let|var|class|abstract class|interface|type|enum) ([A-Za-z_$][\w$]*)/gm;
const LISTED = /^export (?:type )?\{([^}]*)\}/gm;

export interface ModuleExports {
  names: string[];
  /** Export forms the gallery cannot follow. */
  refused: string[];
}

export function moduleExports(source: string): ModuleExports {
  const names = new Set<string>();
  for (const [, name] of source.matchAll(DECLARED)) if (name) names.add(name);
  for (const [, list] of source.matchAll(LISTED)) {
    for (const item of (list ?? '').split(',')) {
      const parts = item
        .trim()
        .replace(/^type\s+/, '')
        .split(/\s+as\s+/);
      const name = (parts[1] ?? parts[0] ?? '').trim();
      if (name) names.add(name);
    }
  }
  const refused = [...source.matchAll(/^export (default\b|\* (?:as \w+ )?from)/gm)].map(
    (m) => `export ${m[1]}`,
  );
  return { names: [...names], refused };
}
