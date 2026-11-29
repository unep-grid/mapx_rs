// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import { dropAt, dropMove } from './list-drag';
import { type StateEntry, toTree } from './list-state';
import { indexViews, treeRows } from './model';
import type { ViewItem } from './types';

const view = (id: string): ViewItem => ({
  id,
  versionId: '1',
  type: 'vt',
  projectId: null,
  modifiedAt: null,
  editable: false,
  metadataCheck: null,
  vector: null,
  raster: null,
  title: { en: id },
  collections: [],
  extent: null,
  isPublic: true,
});
const STATE: StateEntry[] = [
  { id: 'A', type: 'item', group: 'root' },
  { id: 'G', type: 'group', group: 'root', title: { en: 'G' }, color: null, collapsed: false },
  { id: 'B', type: 'item', group: 'G' },
  { id: 'C', type: 'item', group: 'root' },
];
const entries = new Map(indexViews(['A', 'B', 'C'].map(view), 'en').map((e) => [e.view.id, e]));
const rows = treeRows(toTree(STATE), entries, new Set(['A', 'B', 'C']), (_, s) => s, false); // A G B C
const placed = rows.map((_, index) => ({ index, start: index * 70, size: 70 }));
const flat = (s: StateEntry[] | null) => s?.map((e) => `${e.id}@${e.group}`);

describe('dropAt', () => {
  it('finds before or after a view, before or into a group', () => {
    expect(dropAt(rows, placed, 10)).toEqual({ index: 0, where: 'before' });
    expect(dropAt(rows, placed, 60)).toEqual({ index: 0, where: 'after' });
    expect(dropAt(rows, placed, 75)).toEqual({ index: 1, where: 'before' });
    expect(dropAt(rows, placed, 120)).toEqual({ index: 1, where: 'into' });
    expect(dropAt(rows, placed, 1000)).toBeNull();
  });
});

describe('dropMove', () => {
  it('moves a view before or after another, into a group, or nowhere onto itself', () => {
    expect(flat(dropMove(STATE, rows, 'C', { index: 0, where: 'before' }))).toEqual([
      'C@root',
      'A@root',
      'G@root',
      'B@G',
    ]);
    expect(flat(dropMove(STATE, rows, 'A', { index: 3, where: 'after' }))).toEqual([
      'G@root',
      'B@G',
      'C@root',
      'A@root',
    ]);
    expect(flat(dropMove(STATE, rows, 'C', { index: 1, where: 'into' }))).toEqual([
      'A@root',
      'G@root',
      'C@G',
      'B@G',
    ]);
    expect(flat(dropMove(STATE, rows, 'A', { index: 2, where: 'before' }))).toEqual([
      'G@root',
      'A@G',
      'B@G',
      'C@root',
    ]);
    expect(dropMove(STATE, rows, 'A', { index: 0, where: 'after' })).toBeNull();
  });

  it('never drops a group into itself; a drop that moves nothing is no change', () => {
    expect(dropMove(STATE, rows, 'G', { index: 2, where: 'after' })).toBeNull();
    // Back where it was: before the group that follows it.
    expect(dropMove(STATE, rows, 'A', { index: 1, where: 'before' })).toBeNull();
  });
});
