// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import { move } from './list-state';
import { createListStore, type KeyValue } from './list-store';

function memory(): KeyValue & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}
const ids = (s: readonly { id: string }[]) => s.map((e) => e.id);
const STATE = [
  { id: 'A', type: 'item', group: 'root' },
  { id: 'B', type: 'item', group: 'root' },
];

describe('createListStore', () => {
  it('starts from the project state, new views first', () => {
    const s = createListStore(memory());
    s.load('P', STATE, ['A', 'B', 'N']);
    expect(ids(s.getSnapshot().state)).toEqual(['N', 'A', 'B']);
    expect(s.getSnapshot()).toMatchObject({ local: false, canUndo: false });
  });

  it('keeps changes in this browser per project, undoes them and resets to the project state', () => {
    const storage = memory();
    const s = createListStore(storage);
    s.load('P', STATE, ['A', 'B']);
    s.apply((st) => move(st, 'B', 'top'));
    expect(ids(s.getSnapshot().state)).toEqual(['B', 'A']);
    expect(s.getSnapshot()).toMatchObject({ local: true, canUndo: true });
    // Another visit: the local copy comes back.
    const again = createListStore(storage);
    again.load('P', STATE, ['A', 'B']);
    expect(ids(again.getSnapshot().state)).toEqual(['B', 'A']);
    s.undo();
    expect(ids(s.getSnapshot().state)).toEqual(['A', 'B']);
    expect(s.getSnapshot().canUndo).toBe(false);
    s.apply((st) => move(st, 'B', 'top'));
    s.reset();
    expect(ids(s.getSnapshot().state)).toEqual(['A', 'B']);
    expect(storage.data.has('mapx:views-state:P')).toBe(false);
  });

  it('remembers groupless mode, and survives a storage that throws', () => {
    const storage = memory();
    const s = createListStore(storage);
    s.load('P', STATE, ['A', 'B']);
    s.setGroupless(true);
    const again = createListStore(storage);
    again.load('P', STATE, ['A', 'B']);
    expect(again.getSnapshot().groupless).toBe(true);
    const broken: KeyValue = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('denied');
      },
      removeItem: () => {},
    };
    const b = createListStore(broken);
    b.load('P', STATE, ['A', 'B']);
    b.apply((st) => move(st, 'B', 'top'));
    expect(ids(b.getSnapshot().state)).toEqual(['B', 'A']);
  });

  it('takes a state saved in the project as the project state, the local copy dropped', () => {
    const storage = memory();
    const s = createListStore(storage);
    s.load('P', STATE, ['A', 'B']);
    s.apply((st) => move(st, 'B', 'top'));
    s.saved(s.getSnapshot().state);
    expect(s.getSnapshot()).toMatchObject({ local: false });
    expect(ids(s.getSnapshot().original)).toEqual(['B', 'A']);
    expect(storage.data.has('mapx:views-state:P')).toBe(false);
    s.reset();
    expect(ids(s.getSnapshot().state)).toEqual(['B', 'A']);
  });

  it('drops a local copy that does not decode, back to the project state', () => {
    const storage = memory();
    storage.setItem('mapx:views-state:P', '{bad json');
    const s = createListStore(storage);
    s.load('P', STATE, ['A', 'B']);
    expect(s.getSnapshot()).toMatchObject({ local: false });
    expect(ids(s.getSnapshot().state)).toEqual(['A', 'B']);
    expect(storage.data.has('mapx:views-state:P')).toBe(false);
  });

  it('reorders local views in an empty project and remembers their order across reload', () => {
    const storage = memory();
    const s = createListStore(storage);
    s.load('EMPTY', [], []);
    s.syncLocal(['L1', 'L2']);
    expect(ids(s.getSnapshot().state)).toEqual(['L1', 'L2']);
    s.apply((st) => move(st, 'L1', 'down'));
    expect(ids(s.getSnapshot().state)).toEqual(['L2', 'L1']);

    // Reload: project loads empty first, then local views arrive from IndexedDB.
    const again = createListStore(storage);
    again.load('EMPTY', [], []);
    again.syncLocal(['L1', 'L2']);
    expect(ids(again.getSnapshot().state)).toEqual(['L2', 'L1']);
  });
});
