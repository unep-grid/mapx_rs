// SPDX-License-Identifier: GPL-3.0-or-later
import { catalogLayer, searchLayers } from './catalog';

describe('zartigl catalog', () => {
  it('searches the built-in catalog and reads a layer with its source types', async () => {
    const all = await searchLayers('', 500);
    expect(all.length).toBeGreaterThan(10);
    const first = all[0];
    if (!first) throw new Error('empty catalog');
    expect(first.title.en).toBeTruthy();
    const found = await searchLayers(first.title.en ?? '');
    expect(found.map((l) => l.id)).toContain(first.id);
    const layer = await catalogLayer(first.id);
    expect(layer?.sources.length).toBeGreaterThan(0);
    expect(new Set(layer?.sources).size).toBe(layer?.sources.length);
    expect(new Set(all.map((l) => l.kind))).toEqual(new Set(['scalar', 'vector']));
    expect(await catalogLayer('no-such-layer')).toBeNull();
  });
});
