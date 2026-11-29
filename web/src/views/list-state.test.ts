// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import {
  addGroup,
  decodeState,
  fromTree,
  move,
  moveTo,
  reconcile,
  removeGroup,
  sortGroup,
  type StateEntry,
  toTree,
  updateGroup,
} from './list-state';

const g = (id: string, group = 'root', title = id): StateEntry => ({
  id,
  type: 'group',
  group,
  title: { en: title },
  color: null,
  collapsed: false,
});
const i = (id: string, group = 'root'): StateEntry => ({ id, type: 'item', group });
/** The state as `id@parent` strings, for short assertions. */
const flat = (s: readonly StateEntry[]) => s.map((e) => `${e.id}@${e.group}`);

const STATE: StateEntry[] = [i('A'), g('G1'), i('B', 'G1'), g('G2', 'G1'), i('C', 'G2'), i('D')];

describe('decodeState', () => {
  it('keeps valid entries, drops bad ones, and sends unknown parents to the root', () => {
    expect(
      flat(
        decodeState([
          { id: 'A', type: 'item', group: 'root' },
          { id: 'G', type: 'group', title: { en: 'Water', x: 3 }, color: 'red' },
          { id: 'B', type: 'item', group: 'G' },
          { id: 'C', type: 'item', group: 'later' },
          { id: 'A', type: 'item' },
          { id: 'bad id', type: 'item' },
          { id: 'root', type: 'group' },
          null,
        ]),
      ),
    ).toEqual(['A@root', 'G@root', 'B@G', 'C@root']);
    expect(
      decodeState([{ id: 'G', type: 'group', title: { en: ' W ' }, color: '#ABC' }])[0],
    ).toMatchObject({ title: { en: 'W' }, color: '#ABC' });
    expect(decodeState({})).toEqual([]);
  });
});

describe('reconcile', () => {
  it('adds new views at the top and keeps the views not listed (hidden, not lost)', () => {
    expect(flat(reconcile(STATE, ['D', 'B', 'N']))).toEqual([
      'N@root',
      'A@root',
      'G1@root',
      'B@G1',
      'G2@G1',
      'C@G2',
      'D@root',
    ]);
  });
});

describe('tree', () => {
  it('round-trips a nested state', () => {
    expect(fromTree(toTree(STATE))).toEqual(STATE);
  });
});

describe('moves', () => {
  it('moves among siblings: top, up, down, bottom', () => {
    expect(flat(move(STATE, 'D', 'top'))).toEqual([
      'D@root',
      'A@root',
      'G1@root',
      'B@G1',
      'G2@G1',
      'C@G2',
    ]);
    expect(flat(move(STATE, 'D', 'up'))).toEqual([
      'A@root',
      'D@root',
      'G1@root',
      'B@G1',
      'G2@G1',
      'C@G2',
    ]);
    expect(flat(move(STATE, 'A', 'down'))).toEqual([
      'G1@root',
      'B@G1',
      'G2@G1',
      'C@G2',
      'A@root',
      'D@root',
    ]);
    expect(flat(move(STATE, 'A', 'bottom'))).toEqual([
      'G1@root',
      'B@G1',
      'G2@G1',
      'C@G2',
      'D@root',
      'A@root',
    ]);
    // Already first / last: unchanged.
    expect(move(STATE, 'A', 'up')).toEqual(STATE);
    expect(move(STATE, 'D', 'down')).toEqual(STATE);
  });

  it('moves a group with its subtree, never into itself', () => {
    expect(flat(moveTo(STATE, 'G1', 'root', 2))).toEqual([
      'A@root',
      'D@root',
      'G1@root',
      'B@G1',
      'G2@G1',
      'C@G2',
    ]);
    expect(flat(moveTo(STATE, 'A', 'G2', 0))).toEqual([
      'G1@root',
      'B@G1',
      'G2@G1',
      'A@G2',
      'C@G2',
      'D@root',
    ]);
    expect(moveTo(STATE, 'G1', 'G2', 0)).toEqual(STATE);
    // Into an item or an unknown id: nothing moves, nothing is lost.
    expect(moveTo(STATE, 'G2', 'A', 0)).toEqual(STATE);
    expect(moveTo(STATE, 'A', 'nope', 0)).toEqual(STATE);
  });
});

describe('groups', () => {
  it('adds a group at the top of its parent, with an item when given', () => {
    expect(flat(addGroup(STATE, 'root', 'N', { en: 'New' }, 'D'))).toEqual([
      'N@root',
      'D@N',
      'A@root',
      'G1@root',
      'B@G1',
      'G2@G1',
      'C@G2',
    ]);
    expect(flat(addGroup(STATE, 'G1', 'N', { en: 'New' }))).toEqual([
      'A@root',
      'G1@root',
      'N@G1',
      'B@G1',
      'G2@G1',
      'C@G2',
      'D@root',
    ]);
  });

  it('removes a group, its content going to its parent in its place', () => {
    expect(flat(removeGroup(STATE, 'G1'))).toEqual([
      'A@root',
      'B@root',
      'G2@root',
      'C@G2',
      'D@root',
    ]);
  });

  it('renames, colours and folds a group', () => {
    expect(
      updateGroup(STATE, 'G1', { title: { en: 'Water' }, color: '#3366ff', collapsed: true })[1],
    ).toMatchObject({ title: { en: 'Water' }, color: '#3366ff', collapsed: true });
  });
});

describe('sortGroup', () => {
  const text = (e: StateEntry) => ({ A: 'zebra', D: 'apple', G1: 'mango' })[e.id] ?? e.id;
  const date = (e: StateEntry) => ({ A: 3, D: 1, G1: 2 })[e.id] ?? 0;
  it('sorts the children of a group by text or date, their subtrees with them', () => {
    expect(flat(sortGroup(STATE, 'root', 'text_asc', text, date, 'en'))).toEqual([
      'D@root',
      'G1@root',
      'B@G1',
      'G2@G1',
      'C@G2',
      'A@root',
    ]);
    expect(
      flat(sortGroup(STATE, 'root', 'text_desc', text, date, 'en')).map((x) => x.split('@')[0]),
    ).toEqual(['A', 'G1', 'B', 'G2', 'C', 'D']);
    // date_asc: new first (legacy).
    expect(
      flat(sortGroup(STATE, 'root', 'date_asc', text, date, 'en')).map((x) => x.split('@')[0]),
    ).toEqual(['A', 'G1', 'B', 'G2', 'C', 'D']);
  });
});
