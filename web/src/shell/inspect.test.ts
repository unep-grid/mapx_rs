// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import { inspect } from './inspect';

describe('inspect', () => {
  it('reads the layers of a local view, a polygon once (its fill, not again its outline)', () => {
    const layers = new Set([
      'mx-view:MX-GJ-A:fill',
      'mx-view:MX-GJ-A:outline',
      'mx-view:MX-GJ-B:point',
    ]);
    const hit = { properties: { name: 'Leman', id: 7 } };
    const map = {
      getLayer: (id: string) => (layers.has(id) ? { id } : undefined),
      queryRenderedFeatures: (_: unknown, o: { layers: string[] }) =>
        o.layers[0]?.startsWith('mx-view:MX-GJ-A') || o.layers[0] === 'mx-view:MX-GJ-B:point'
          ? [hit]
          : [],
    } as never;
    const blocks = inspect(map, [1, 1], ['MX-GJ-A', 'MX-GJ-B'], new Map([['MX-GJ-A', 'Lakes']]));
    expect(blocks).toEqual([
      // A local view's own `id` attribute is shown (only the placeholders' is internal).
      {
        id: 'MX-GJ-A',
        title: 'Lakes',
        attributes: [
          ['name', 'Leman'],
          ['id', '7'],
        ],
      },
      {
        id: 'MX-GJ-B',
        title: 'MX-GJ-B',
        attributes: [
          ['name', 'Leman'],
          ['id', '7'],
        ],
      },
    ]);
  });
});
