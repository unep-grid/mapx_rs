// SPDX-License-Identifier: GPL-3.0-or-later
// The public names of a library module, read by the TypeScript parser (tests
// only: the gallery page never imports this): declarations, destructured
// constants, export lists (renamed, typed, re-exported) and namespace
// re-exports. `export default`, `export =` and `export * from` (typed or
// not) are refused: they hide names from the gallery (entries.test.tsx).
import ts from 'typescript';

export interface ModuleExports {
  names: string[];
  /** Export forms the gallery cannot follow. */
  refused: string[];
}

const bindingNames = (name: ts.BindingName): string[] =>
  ts.isIdentifier(name)
    ? [name.text]
    : name.elements.flatMap((el) => (ts.isOmittedExpression(el) ? [] : bindingNames(el.name)));

const modifiers = (node: ts.Node): readonly ts.ModifierLike[] =>
  (ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined) ?? [];

export function moduleExports(source: string, fileName = 'module.tsx'): ModuleExports {
  const file = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    false,
    ts.ScriptKind.TSX,
  );
  const names = new Set<string>();
  const refused: string[] = [];
  for (const stmt of file.statements) {
    if (ts.isExportAssignment(stmt)) {
      refused.push(stmt.isExportEquals ? 'export =' : 'export default');
      continue;
    }
    if (ts.isExportDeclaration(stmt)) {
      const clause = stmt.exportClause;
      if (!clause) refused.push(stmt.isTypeOnly ? 'export type * from' : 'export * from');
      else if (ts.isNamespaceExport(clause)) names.add(clause.name.text);
      else for (const el of clause.elements) names.add(el.name.text);
      continue;
    }
    const mods = modifiers(stmt);
    if (!mods.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue;
    if (mods.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)) {
      refused.push('export default');
      continue;
    }
    if (ts.isVariableStatement(stmt)) {
      for (const d of stmt.declarationList.declarations)
        for (const n of bindingNames(d.name)) names.add(n);
    } else if (
      (ts.isFunctionDeclaration(stmt) ||
        ts.isClassDeclaration(stmt) ||
        ts.isInterfaceDeclaration(stmt) ||
        ts.isTypeAliasDeclaration(stmt) ||
        ts.isEnumDeclaration(stmt) ||
        ts.isModuleDeclaration(stmt)) &&
      stmt.name &&
      ts.isIdentifier(stmt.name)
    ) {
      names.add(stmt.name.text);
    }
  }
  return { names: [...names], refused };
}
