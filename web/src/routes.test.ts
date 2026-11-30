// SPDX-License-Identifier: GPL-3.0-or-later
import { routeFor } from './routes';

describe('routeFor', () => {
  it.each([
    ['/', 'home'],
    ['', 'home'],
    ['/catalog', 'catalog'],
    ['/catalog/', 'catalog'],
    ['/gallery', 'catalog'],
    ['/catalog/x', 'home'],
    ['/unknown', 'home'],
  ] as const)('%j is %s', (path, route) => {
    expect(routeFor(path)).toBe(route);
  });
});
