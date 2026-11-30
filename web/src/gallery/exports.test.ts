// SPDX-License-Identifier: GPL-3.0-or-later
import { moduleExports } from './exports';

describe('moduleExports', () => {
  it('reads declarations and export lists, renamed and typed', () => {
    const src = [
      'export function A() {}',
      'export async function B() {}',
      'export const c = 1;',
      'export interface D {}',
      'export type E = 1;',
      'export enum F {}',
      'const g = 1, h = 2;',
      'export { g, h as H };',
      'export type { LucideIcon };',
      "export { I as J } from './x';",
      'function notExported() {}',
    ].join('\n');
    expect(moduleExports(src).names.sort()).toEqual(
      ['A', 'B', 'D', 'E', 'F', 'H', 'J', 'LucideIcon', 'c', 'g'].sort(),
    );
    expect(moduleExports(src).refused).toEqual([]);
  });

  it('refuses default and star exports', () => {
    const { refused } = moduleExports("export default X;\nexport * from './y';");
    expect(refused).toEqual(['export default', 'export * from']);
  });
});
