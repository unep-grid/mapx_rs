// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import { type LocalViewsDb, memoryLocalViews } from './db';
import type { LocalData } from './parse';
import { createLocalViews, localViewId, titleOf } from './store';

const data: LocalData = {
  geojson: { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { a: 1 }, geometry: { type: 'Point', coordinates: [6, 46] } }] },
  geometry: 'point',
  extent: [6, 46, 6, 46],
  attributes: ['a'],
  count: 1,
};

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('local views', () => {
  it('have legacy ids and file titles', () => {
    expect(localViewId(() => 0)).toBe('MX-GJ-AAAAAAAAAA');
    expect(localViewId()).toMatch(/^MX-GJ-[A-Z0-9]{10}$/);
    expect(titleOf('Swiss places.geojson')).toBe('Swiss places');
    expect(titleOf('.hidden')).toBe('.hidden');
  });

  it('are kept per project, newest first, and come back after a reload', async () => {
    const db = memoryLocalViews();
    let t = 1000;
    const a = createLocalViews(db, () => t++);
    a.setProject('P');
    const first = await a.add('P', 'one.geojson', data);
    await a.add('P', 'two.geojson', data);
    expect(first?.kept).toBe(true);
    expect(a.getSnapshot().map((v) => v.title.en)).toEqual(['two', 'one']);
    const view = a.getSnapshot()[1];
    expect(view).toMatchObject({ type: 'gj', projectId: 'P', extent: { lng1: 6, lat1: 46 }, abstract: { en: 'one.geojson' }, editable: true });
    expect(view?.local?.geojson.features).toHaveLength(1);

    // Another project shows its own; the first comes back from the store.
    a.setProject('Q');
    expect(a.getSnapshot()).toEqual([]);
    const reloaded = createLocalViews(db);
    reloaded.setProject('P');
    await flush();
    expect(reloaded.getSnapshot().map((v) => v.title.en)).toEqual(['two', 'one']);

    await reloaded.remove(first?.view.id ?? '');
    expect(reloaded.getSnapshot().map((v) => v.title.en)).toEqual(['two']);
    expect((await db.list('P')).map((r) => r.title)).toEqual(['two']);
  });

  it('refuse a view for a project not shown', async () => {
    const s = createLocalViews(memoryLocalViews());
    s.setProject('P');
    expect(await s.add('Q', 'x.geojson', data)).toBeNull();
    expect(s.getSnapshot()).toEqual([]);
  });

  it('stay listed when this browser cannot remove them, and say so', async () => {
    const db = memoryLocalViews();
    const s = createLocalViews({ ...db, remove: () => Promise.reject(new Error('abort')) });
    s.setProject('P');
    const r = await s.add('P', 'x.geojson', data);
    expect(await s.remove(r?.view.id ?? '')).toBe(false);
    expect(s.getSnapshot().map((v) => v.id)).toEqual([r?.view.id]);
  });

  it('keep the session copies of a project across project switches', async () => {
    const s = createLocalViews(null);
    s.setProject('P');
    const r = await s.add('P', 'x.geojson', data);
    s.setProject('Q');
    expect(s.getSnapshot()).toEqual([]);
    s.setProject('P');
    expect(s.getSnapshot().map((v) => v.id)).toEqual([r?.view.id]);
    expect(await s.remove(r?.view.id ?? '')).toBe(true);
    s.setProject('Q');
    s.setProject('P');
    expect(s.getSnapshot()).toEqual([]);
  });

  it('are shown for the session when the browser cannot keep them', async () => {
    const failing: LocalViewsDb = { list: () => Promise.resolve([]), put: () => Promise.reject(new Error('quota')), remove: () => Promise.resolve() };
    const s = createLocalViews(failing);
    s.setProject('P');
    const r = await s.add('P', 'x.geojson', data);
    expect(r?.kept).toBe(false);
    expect(s.getSnapshot()).toHaveLength(1);
    const none = createLocalViews(null);
    none.setProject('P');
    expect((await none.add('P', 'y.geojson', data))?.kept).toBe(false);
  });
});
