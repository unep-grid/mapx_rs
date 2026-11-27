// SPDX-License-Identifier: GPL-3.0-or-later
// Views list model, independent of React: i18n text resolution, search,
// grouping by category, the flat row model of the virtualised tree, and
// keyboard navigation (docs/views.md).
import { DEFAULT_LANGUAGE, type Language, LANGUAGES } from '@/i18n/languages';

import type { I18nText, ViewItem } from './types';

export interface ResolvedText {
  text: string;
  /** Language tag of `text`, for `lang` on the element; null when empty. */
  lang: string | null;
}

/**
 * Text of an i18n object, by the app's fallback rule (docs/i18n.md): the
 * language, then English; then, unlike the interface bundles, the other
 * interface languages and finally any other tag with a text (sorted, so the
 * choice is stable), because a view title may exist in one language only.
 */
export function resolveText(text: I18nText, lang: Language): ResolvedText {
  const others = Object.keys(text).sort();
  for (const tag of [lang, DEFAULT_LANGUAGE, ...LANGUAGES, ...others]) {
    const value = Object.hasOwn(text, tag) ? text[tag]?.trim() : undefined;
    if (value) return { text: value, lang: tag };
  }
  return { text: '', lang: null };
}

/**
 * Search form of a text: lower case, without the combining diacritics of
 * Latin, Greek and Cyrillic (U+0300–U+036F after NFD: é → e). Other marks
 * are letters of their script (Bengali vowel signs: দিন ≠ দান) and stay; NFC
 * puts back what NFD split but was not removed.
 */
export const foldText = (s: string): string =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC').toLowerCase().trim();

/** Category of views without a collection. */
export const OTHER = '';

/** Category of a view: its first collection (docs/views.md). */
export const categoryOf = (view: ViewItem): string => view.collections[0]?.trim() || OTHER;

export interface ViewEntry {
  view: ViewItem;
  /** Resolved title, or the view id when it has none. */
  title: string;
  titleLang: string | null;
  category: string;
  /** Folded title, searched. */
  folded: string;
}

/** Resolved, searchable entries of `views` for a language (memoise per language). */
export function indexViews(views: readonly ViewItem[], lang: Language): ViewEntry[] {
  return views.map((view) => {
    const { text, lang: titleLang } = resolveText(view.title, lang);
    return { view, title: text || view.id, titleLang, category: categoryOf(view), folded: foldText(text || view.id) };
  });
}

export interface ViewGroup {
  /** Category; OTHER for views without one. */
  id: string;
  entries: ViewEntry[];
}

/** Entries whose title holds every word of `query` (folded: no case, no diacritics). */
export function searchViews(entries: readonly ViewEntry[], query: string): ViewEntry[] {
  const words = foldText(query).split(/\s+/).filter(Boolean);
  return words.length === 0 ? [...entries] : entries.filter((entry) => words.every((w) => entry.folded.includes(w)));
}

/**
 * Entries whose title holds every word of `query`, grouped by category:
 * groups by name with OTHER last, entries by title, in `lang` collation.
 */
export function groupViews(entries: readonly ViewEntry[], query: string, lang: Language): ViewGroup[] {
  const byCategory = new Map<string, ViewEntry[]>();
  for (const entry of searchViews(entries, query)) {
    const list = byCategory.get(entry.category);
    if (list) list.push(entry);
    else byCategory.set(entry.category, [entry]);
  }
  const collator = new Intl.Collator(lang, { sensitivity: 'base', numeric: true });
  return [...byCategory]
    .sort(([a], [b]) => (a === OTHER ? 1 : b === OTHER ? -1 : collator.compare(a, b)))
    .map(([id, list]) => ({ id, entries: list.sort((a, b) => collator.compare(a.title, b.title)) }));
}

interface TreeRow {
  key: string;
  level: 1 | 2;
  /** Position among siblings (1-based) and their count: aria-posinset / aria-setsize. */
  posinset: number;
  setsize: number;
}

export interface GroupRow extends TreeRow {
  kind: 'group';
  id: string;
  count: number;
  expanded: boolean;
}

export interface ViewRow extends TreeRow {
  kind: 'view';
  entry: ViewEntry;
  group: string;
  /** Index of the group row. */
  parent: number;
}

export type Row = GroupRow | ViewRow;

export const groupKey = (id: string): string => `g:${id}`;
export const viewKey = (id: string): string => `v:${id}`;

/** Header and view rows in display order; collapsed groups keep their header only. */
export function flattenRows(groups: readonly ViewGroup[], collapsed: ReadonlySet<string>): Row[] {
  const rows: Row[] = [];
  groups.forEach((g, gi) => {
    const expanded = !collapsed.has(g.id);
    rows.push({ kind: 'group', key: groupKey(g.id), id: g.id, level: 1, posinset: gi + 1, setsize: groups.length, count: g.entries.length, expanded });
    if (!expanded) return;
    const parent = rows.length - 1;
    g.entries.forEach((entry, i) => {
      rows.push({ kind: 'view', key: viewKey(entry.view.id), entry, group: g.id, parent, level: 2, posinset: i + 1, setsize: g.entries.length });
    });
  });
  return rows;
}

export type NavAction =
  | { type: 'focus'; index: number }
  | { type: 'expand'; group: string; expanded: boolean }
  | { type: 'toggle'; id: string };

/**
 * What a key does on row `index` (WAI-ARIA tree view): Up/Down/Home/End move;
 * Right (Left in right-to-left text) opens a group or enters it, Left closes
 * a group or goes from a view to its group; Space/Enter toggle a view on the
 * map or fold a group. Null: the key is not handled.
 */
export function navigate(rows: readonly Row[], index: number, key: string, dir: 'ltr' | 'rtl'): NavAction | null {
  const row = rows[index];
  if (!row) return null;
  const last = rows.length - 1;
  const forward = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
  const back = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
  switch (key) {
    case 'ArrowDown':
      return { type: 'focus', index: Math.min(last, index + 1) };
    case 'ArrowUp':
      return { type: 'focus', index: Math.max(0, index - 1) };
    case 'Home':
      return { type: 'focus', index: 0 };
    case 'End':
      return { type: 'focus', index: last };
    case forward:
      if (row.kind === 'view') return null;
      if (!row.expanded) return { type: 'expand', group: row.id, expanded: true };
      return rows[index + 1]?.kind === 'view' ? { type: 'focus', index: index + 1 } : null;
    case back:
      if (row.kind === 'group') return row.expanded ? { type: 'expand', group: row.id, expanded: false } : null;
      return { type: 'focus', index: row.parent };
    case ' ':
    case 'Enter':
      return row.kind === 'view' ? { type: 'toggle', id: row.entry.view.id } : { type: 'expand', group: row.id, expanded: !row.expanded };
    default:
      return null;
  }
}
