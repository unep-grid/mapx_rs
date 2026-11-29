// SPDX-License-Identifier: GPL-3.0-or-later
import { generateViews, HAND_WRITTEN } from './fixture';
import { type StateEntry, toTree } from './list-state';
import {
  categoryOf,
  foldText,
  indexViews,
  navigate,
  OTHER,
  resolveText,
  type Row,
  searchViews,
  treeRows,
} from './model';
import { decodeViews } from './decode';
import type { ViewItem } from './types';

const view = (
  id: string,
  title: ViewItem['title'],
  collections: string[] = ['Water'],
  type: ViewItem['type'] = 'vt',
): ViewItem => ({
  id,
  versionId: '1',
  type,
  projectId: null,
  modifiedAt: null,
  editable: false,
  metadataCheck: null,
  vector: null,
  raster: null,
  title,
  collections,
  extent: null,
  isPublic: true,
});

describe('resolveText', () => {
  it('takes the language, then English, then any other language', () => {
    expect(resolveText({ en: 'Rivers', fr: 'Rivières' }, 'fr')).toEqual({
      text: 'Rivières',
      lang: 'fr',
    });
    expect(resolveText({ en: 'Rivers', fr: 'Rivières' }, 'de')).toEqual({
      text: 'Rivers',
      lang: 'en',
    });
    expect(resolveText({ ar: 'الأنهار' }, 'fr')).toEqual({ text: 'الأنهار', lang: 'ar' });
  });

  it('then takes any other language tag, keeping it', () => {
    expect(resolveText({ it: 'Lago' }, 'en')).toEqual({ text: 'Lago', lang: 'it' });
    expect(resolveText({ 'pt-BR': 'Lagoa', it: 'Lago' }, 'fr')).toEqual({
      text: 'Lago',
      lang: 'it',
    });
    expect(resolveText({ it: 'Lago', ar: 'بحيرة' }, 'en')).toEqual({ text: 'بحيرة', lang: 'ar' });
  });

  it('skips blank texts and gives an empty text when none is left', () => {
    expect(resolveText({ fr: '  ', en: 'Rivers' }, 'fr')).toEqual({ text: 'Rivers', lang: 'en' });
    expect(resolveText({}, 'en')).toEqual({ text: '', lang: null });
  });
});

describe('foldText', () => {
  it('ignores case and diacritics', () => {
    expect(foldText('Écosystèmes CÔTIERS')).toBe('ecosystemes cotiers');
    expect(foldText('São Tomé')).toBe(foldText('sao tome'));
  });

  it('keeps the marks that are letters of other scripts', () => {
    // Bengali vowel signs: "din" (day) and "dan" (gift) differ.
    expect(foldText('দিন')).not.toBe(foldText('দান'));
    expect(foldText('দিন')).toBe('দিন'.normalize('NFC'));
    expect(foldText('Écosystèmes')).toBe('ecosystemes');
  });
});

describe('categoryOf', () => {
  it('is the first collection, trimmed, or OTHER', () => {
    expect(categoryOf(view('a', {}, [' Water ', 'Forest']))).toBe('Water');
    expect(categoryOf(view('a', {}, []))).toBe(OTHER);
    expect(categoryOf(view('a', {}, ['  ']))).toBe(OTHER);
  });
});

describe('searchViews', () => {
  const views = [
    view('1', { en: 'Rivers' }, ['Water']),
    view('2', { en: 'Lakes', fr: 'Lacs' }, ['Water']),
    view('3', { fr: 'Écosystèmes côtiers' }, ['Coast']),
    view('4', { en: 'Population density' }, []),
  ];
  const ids = (lang: 'en' | 'fr', q: string) =>
    searchViews(indexViews(views, lang), q).map((e) => e.view.id);

  it('filters by resolved title in the current language, ignoring case and diacritics', () => {
    expect(ids('fr', 'lac')).toEqual(['2']);
    expect(ids('en', 'LAKE')).toEqual(['2']);
    expect(ids('en', 'ECOSYSTEMES cot')).toEqual(['3']);
    expect(ids('en', 'nothing')).toEqual([]);
  });

  it('matches every word of the query, in any order', () => {
    expect(ids('en', 'density population')).toEqual(['4']);
  });

  it('filters 1000 generated views well within a frame budget', () => {
    const entries = indexViews(decodeViews(generateViews(1000)), 'en');
    const start = performance.now();
    for (const q of ['f', 'fo', 'for', 'fore', 'fores', 'forest']) searchViews(entries, q);
    // Six keystrokes; generous bound so a slow CI never flakes.
    expect(performance.now() - start).toBeLessThan(500);
  });
});

// A list state: view 1 at the top, group W (views 2, then group X holding view 3), view 4.
const STATE: StateEntry[] = [
  { id: '1', type: 'item', group: 'root' },
  {
    id: 'W',
    type: 'group',
    group: 'root',
    title: { en: 'Water' },
    color: '#3366ff',
    collapsed: false,
  },
  { id: '2', type: 'item', group: 'W' },
  { id: 'X', type: 'group', group: 'W', title: { en: 'Coast' }, color: null, collapsed: true },
  { id: '3', type: 'item', group: 'X' },
  { id: '4', type: 'item', group: 'root' },
];
const ENTRIES = new Map(
  indexViews(
    ['1', '2', '3', '4'].map((id) => view(id, { en: `View ${id}` })),
    'en',
  ).map((e) => [e.view.id, e]),
);
const rowsOf = (
  shown = ['1', '2', '3', '4'],
  folded: Record<string, boolean> = {},
  filtering = false,
) =>
  treeRows(toTree(STATE), ENTRIES, new Set(shown), (id, stored) => folded[id] ?? stored, filtering);

describe('treeRows', () => {
  it('gives the rows of the nested state in order, with depth, parent and positions', () => {
    const rows = rowsOf();
    // X is folded in the state: its views are left out.
    expect(rows.map((r) => r.key)).toEqual(['v:1', 'g:W', 'v:2', 'g:X', 'v:4']);
    expect(rows[1]).toMatchObject({
      kind: 'group',
      level: 1,
      parent: -1,
      posinset: 2,
      setsize: 3,
      count: 2,
      expanded: true,
      color: '#3366ff',
    });
    expect(rows[2]).toMatchObject({
      kind: 'view',
      level: 2,
      parent: 1,
      group: 'W',
      posinset: 1,
      setsize: 2,
    });
    expect(rows[3]).toMatchObject({
      kind: 'group',
      level: 2,
      parent: 1,
      count: 1,
      expanded: false,
    });
  });

  it('unfolds a group on demand, and leaves out groups without matches while filtering', () => {
    expect(rowsOf(undefined, { X: false }).map((r) => r.key)).toEqual([
      'v:1',
      'g:W',
      'v:2',
      'g:X',
      'v:3',
      'v:4',
    ]);
    expect(rowsOf(['3'], { X: false }, true).map((r) => r.key)).toEqual(['g:W', 'g:X', 'v:3']);
    // Not filtering: empty groups show.
    expect(rowsOf(['1'], {}, false).map((r) => r.key)).toEqual(['v:1', 'g:W', 'g:X']);
  });
});

describe('navigate', () => {
  const open = rowsOf(undefined, { X: false }); // v:1 g:W v:2 g:X v:3 v:4
  const closed = rowsOf(undefined, { W: true }); // v:1 g:W v:4
  const nav = (rows: Row[], index: number, key: string, dir: 'ltr' | 'rtl' = 'ltr') =>
    navigate(rows, index, key, dir);

  it('moves up, down, home and end, stopping at the ends', () => {
    expect(nav(open, 0, 'ArrowDown')).toEqual({ type: 'focus', index: 1 });
    expect(nav(open, 5, 'ArrowDown')).toEqual({ type: 'focus', index: 5 });
    expect(nav(open, 2, 'ArrowUp')).toEqual({ type: 'focus', index: 1 });
    expect(nav(open, 0, 'ArrowUp')).toEqual({ type: 'focus', index: 0 });
    expect(nav(open, 2, 'Home')).toEqual({ type: 'focus', index: 0 });
    expect(nav(open, 2, 'End')).toEqual({ type: 'focus', index: 5 });
  });

  it('expands, enters, leaves and collapses nested groups with the arrows', () => {
    expect(nav(closed, 1, 'ArrowRight')).toEqual({ type: 'expand', group: 'W', expanded: true });
    expect(nav(open, 1, 'ArrowRight')).toEqual({ type: 'focus', index: 2 });
    expect(nav(open, 2, 'ArrowRight')).toBeNull();
    // From a view in a nested group to that group, then to its parent group.
    expect(nav(open, 4, 'ArrowLeft')).toEqual({ type: 'focus', index: 3 });
    expect(nav(open, 3, 'ArrowLeft')).toEqual({ type: 'expand', group: 'X', expanded: false });
    expect(nav(rowsOf(), 3, 'ArrowLeft')).toEqual({ type: 'focus', index: 1 });
    expect(nav(open, 1, 'ArrowLeft')).toEqual({ type: 'expand', group: 'W', expanded: false });
    // At the top: nowhere to go.
    expect(nav(closed, 1, 'ArrowLeft')).toBeNull();
    expect(nav(open, 0, 'ArrowLeft')).toBeNull();
  });

  it('mirrors left and right in right-to-left languages', () => {
    expect(nav(closed, 1, 'ArrowLeft', 'rtl')).toEqual({
      type: 'expand',
      group: 'W',
      expanded: true,
    });
    expect(nav(open, 2, 'ArrowRight', 'rtl')).toEqual({ type: 'focus', index: 1 });
  });

  it('toggles a view or a group with Space and Enter', () => {
    expect(nav(open, 0, ' ')).toEqual({ type: 'toggle', id: '1' });
    expect(nav(open, 0, 'Enter')).toEqual({ type: 'toggle', id: '1' });
    expect(nav(open, 1, 'Enter')).toEqual({ type: 'expand', group: 'W', expanded: false });
    expect(nav(closed, 1, ' ')).toEqual({ type: 'expand', group: 'W', expanded: true });
  });

  it('ignores other keys and an empty list', () => {
    expect(nav(open, 0, 'a')).toBeNull();
    expect(nav([], 0, 'ArrowDown')).toBeNull();
  });
});

describe('fixtures', () => {
  const hand = decodeViews(HAND_WRITTEN);
  it('hand-written: about twenty views, several categories, unique ids, an RTL-only title', () => {
    expect(HAND_WRITTEN.length).toBeGreaterThanOrEqual(18);
    expect(new Set(HAND_WRITTEN.map((v) => v.id)).size).toBe(HAND_WRITTEN.length);
    expect(new Set(hand.map(categoryOf)).size).toBeGreaterThanOrEqual(4);
    expect(hand.some((v) => Object.keys(v.title).join() === 'ar')).toBe(true);
    expect(hand.some((v) => Object.keys(v.title).join() === 'it')).toBe(true);
    expect(hand.some((v) => Object.keys(v.title).length >= 3)).toBe(true);
    expect(hand.every((v) => v.extent)).toBe(true);
  });

  it('generated: deterministic per seed, n views, unique ids, valid extents', () => {
    const a = generateViews(1000);
    expect(a).toHaveLength(1000);
    expect(generateViews(1000)).toEqual(a);
    expect(generateViews(50, 2)).not.toEqual(generateViews(50, 1));
    expect(new Set(a.map((v) => v.id)).size).toBe(1000);
    for (const v of a) {
      const e = decodeViews([v])[0]?.extent;
      expect(
        e &&
          e.lng1 < e.lng2 &&
          e.lat1 < e.lat2 &&
          e.lng1 >= -180 &&
          e.lng2 <= 180 &&
          e.lat1 >= -85 &&
          e.lat2 <= 85,
      ).toBe(true);
    }
    expect(new Set(decodeViews(a).map(categoryOf)).size).toBeGreaterThan(5);
  });
});
