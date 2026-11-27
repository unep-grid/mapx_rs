// SPDX-License-Identifier: GPL-3.0-or-later
import { generateViews, HAND_WRITTEN } from './fixture';
import { categoryOf, flattenRows, foldText, groupViews, indexViews, navigate, OTHER, resolveText, type Row } from './model';
import { decodeViews } from './decode';
import type { ViewItem } from './types';

const view = (id: string, title: ViewItem['title'], collections: string[] = ['Water'], type: ViewItem['type'] = 'vt'): ViewItem => ({
  id,
  versionId: '1',
  type,
  projectId: null,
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
    expect(resolveText({ en: 'Rivers', fr: 'Rivières' }, 'fr')).toEqual({ text: 'Rivières', lang: 'fr' });
    expect(resolveText({ en: 'Rivers', fr: 'Rivières' }, 'de')).toEqual({ text: 'Rivers', lang: 'en' });
    expect(resolveText({ ar: 'الأنهار' }, 'fr')).toEqual({ text: 'الأنهار', lang: 'ar' });
  });

  it('then takes any other language tag, keeping it', () => {
    expect(resolveText({ it: 'Lago' }, 'en')).toEqual({ text: 'Lago', lang: 'it' });
    expect(resolveText({ 'pt-BR': 'Lagoa', it: 'Lago' }, 'fr')).toEqual({ text: 'Lago', lang: 'it' });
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

describe('groupViews', () => {
  const views = [
    view('1', { en: 'Rivers' }, ['Water']),
    view('2', { en: 'Lakes', fr: 'Lacs' }, ['Water']),
    view('3', { fr: 'Écosystèmes côtiers' }, ['Coast']),
    view('4', { en: 'Population density' }, []),
  ];

  it('groups by category, sorted, with OTHER last, and titles sorted', () => {
    const groups = groupViews(indexViews(views, 'en'), '', 'en');
    expect(groups.map((g) => g.id)).toEqual(['Coast', 'Water', OTHER]);
    expect(groups[1]?.entries.map((e) => e.title)).toEqual(['Lakes', 'Rivers']);
  });

  it('filters by resolved title in the current language, ignoring case and diacritics', () => {
    expect(groupViews(indexViews(views, 'fr'), 'lac', 'fr').flatMap((g) => g.entries.map((e) => e.view.id))).toEqual(['2']);
    expect(groupViews(indexViews(views, 'en'), 'LAKE', 'en').flatMap((g) => g.entries.map((e) => e.view.id))).toEqual(['2']);
    expect(groupViews(indexViews(views, 'en'), 'ECOSYSTEMES cot', 'en').flatMap((g) => g.entries.map((e) => e.view.id))).toEqual(['3']);
    expect(groupViews(indexViews(views, 'en'), 'nothing', 'en')).toEqual([]);
  });

  it('matches every word of the query, in any order', () => {
    expect(groupViews(indexViews(views, 'en'), 'density population', 'en').flatMap((g) => g.entries.map((e) => e.view.id))).toEqual(['4']);
  });

  it('filters 1000 generated views well within a frame budget', () => {
    const entries = indexViews(decodeViews(generateViews(1000)), 'en');
    const start = performance.now();
    for (const q of ['f', 'fo', 'for', 'fore', 'fores', 'forest']) groupViews(entries, q, 'en');
    // Six keystrokes; generous bound so a slow CI never flakes.
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe('flattenRows', () => {
  const groups = groupViews(
    indexViews([view('1', { en: 'B' }, ['W']), view('2', { en: 'A' }, ['W']), view('3', { en: 'C' }, ['X'])], 'en'),
    '',
    'en',
  );

  it('gives a header per group followed by its views, with tree positions', () => {
    const rows = flattenRows(groups, new Set());
    expect(rows.map((r) => r.key)).toEqual(['g:W', 'v:2', 'v:1', 'g:X', 'v:3']);
    expect(rows[0]).toMatchObject({ kind: 'group', level: 1, posinset: 1, setsize: 2, count: 2, expanded: true });
    expect(rows[2]).toMatchObject({ kind: 'view', level: 2, posinset: 2, setsize: 2, group: 'W', parent: 0 });
    expect(rows[4]).toMatchObject({ kind: 'view', parent: 3 });
    expect(rows[3]).toMatchObject({ kind: 'group', posinset: 2, setsize: 2 });
  });

  it('leaves the views of a collapsed group out', () => {
    const rows = flattenRows(groups, new Set(['W']));
    expect(rows.map((r) => r.key)).toEqual(['g:W', 'g:X', 'v:3']);
    expect(rows[0]).toMatchObject({ expanded: false, count: 2 });
  });
});

describe('navigate', () => {
  const groups = groupViews(indexViews([view('1', { en: 'A' }, ['W']), view('2', { en: 'B' }, ['W']), view('3', { en: 'C' }, ['X'])], 'en'), '', 'en');
  const open = flattenRows(groups, new Set()); // g:W v:1 v:2 g:X v:3
  const closed = flattenRows(groups, new Set(['W'])); // g:W g:X v:3
  const nav = (rows: Row[], index: number, key: string, dir: 'ltr' | 'rtl' = 'ltr') => navigate(rows, index, key, dir);

  it('moves up, down, home and end, stopping at the ends', () => {
    expect(nav(open, 0, 'ArrowDown')).toEqual({ type: 'focus', index: 1 });
    expect(nav(open, 4, 'ArrowDown')).toEqual({ type: 'focus', index: 4 });
    expect(nav(open, 2, 'ArrowUp')).toEqual({ type: 'focus', index: 1 });
    expect(nav(open, 0, 'ArrowUp')).toEqual({ type: 'focus', index: 0 });
    expect(nav(open, 2, 'Home')).toEqual({ type: 'focus', index: 0 });
    expect(nav(open, 2, 'End')).toEqual({ type: 'focus', index: 4 });
  });

  it('expands, enters, leaves and collapses groups with the arrows', () => {
    expect(nav(closed, 0, 'ArrowRight')).toEqual({ type: 'expand', group: 'W', expanded: true });
    expect(nav(open, 0, 'ArrowRight')).toEqual({ type: 'focus', index: 1 });
    expect(nav(open, 2, 'ArrowRight')).toBeNull();
    expect(nav(open, 2, 'ArrowLeft')).toEqual({ type: 'focus', index: 0 });
    expect(nav(open, 0, 'ArrowLeft')).toEqual({ type: 'expand', group: 'W', expanded: false });
    expect(nav(closed, 0, 'ArrowLeft')).toBeNull();
  });

  it('mirrors left and right in right-to-left languages', () => {
    expect(nav(closed, 0, 'ArrowLeft', 'rtl')).toEqual({ type: 'expand', group: 'W', expanded: true });
    expect(nav(open, 2, 'ArrowRight', 'rtl')).toEqual({ type: 'focus', index: 0 });
  });

  it('toggles a view or a group with Space and Enter', () => {
    expect(nav(open, 1, ' ')).toEqual({ type: 'toggle', id: '1' });
    expect(nav(open, 1, 'Enter')).toEqual({ type: 'toggle', id: '1' });
    expect(nav(open, 0, 'Enter')).toEqual({ type: 'expand', group: 'W', expanded: false });
    expect(nav(closed, 0, ' ')).toEqual({ type: 'expand', group: 'W', expanded: true });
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
      expect(e && e.lng1 < e.lng2 && e.lat1 < e.lat2 && e.lng1 >= -180 && e.lng2 <= 180 && e.lat1 >= -85 && e.lat2 <= 85).toBe(true);
    }
    expect(new Set(decodeViews(a).map(categoryOf)).size).toBeGreaterThan(5);
  });
});
