// SPDX-License-Identifier: GPL-3.0-or-later
import { moduleExports } from './exports';

describe('moduleExports', () => {
  it('reads declarations, destructured constants and export lists', () => {
    const src = [
      'export function A() {}',
      'export async function B() {}',
      'export const c = 1, d = 2;',
      'export const { e, f: g, ...rest } = obj;',
      'export const [h, , i] = arr;',
      'export interface J {}',
      'export type K = 1;',
      'export enum L {}',
      'export class M {}',
      'const n = 1, o = 2;',
      'export { n, o as O };',
      'export type { LucideIcon };',
      "export { P as Q } from './x';",
      "export * as R from './r';",
      'function notExported() {}',
    ].join('\n');
    const { names, refused } = moduleExports(src);
    expect(names.sort()).toEqual(
      [
        'A',
        'B',
        'J',
        'K',
        'L',
        'LucideIcon',
        'M',
        'O',
        'Q',
        'R',
        'c',
        'd',
        'e',
        'g',
        'h',
        'i',
        'n',
        'rest',
      ].sort(),
    );
    expect(refused).toEqual([]);
  });

  it('refuses default, star and typed star exports', () => {
    const { refused } = moduleExports(
      "export default X;\nexport default function Y() {}\nexport * from './y';\nexport type * from './t';",
    );
    expect(refused).toEqual([
      'export default',
      'export default',
      'export * from',
      'export type * from',
    ]);
  });
});
