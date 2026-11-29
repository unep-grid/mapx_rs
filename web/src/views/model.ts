// SPDX-License-Identifier: GPL-3.0-or-later
// Views list model, independent of React: i18n text resolution, search,
// grouping by category, the flat row model of the virtualised tree, and
// keyboard navigation (docs/views.md).
import { DEFAULT_LANGUAGE, type Language, LANGUAGES } from '@/i18n/languages';

import type { I18nText, ViewItem } from './types';
import { type Node, ROOT } from './list-state';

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
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .toLowerCase()
    .trim();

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
    return {
      view,
      title: text || view.id,
      titleLang,
      category: categoryOf(view),
      folded: foldText(text || view.id),
    };
  });
}

/** Entries whose title holds every word of `query` (folded: no case, no diacritics). */
export function searchViews(entries: readonly ViewEntry[], query: string): ViewEntry[] {
  const words = foldText(query).split(/\s+/).filter(Boolean);
  return words.length === 0
    ? [...entries]
    : entries.filter((entry) => words.every((w) => entry.folded.includes(w)));
}

interface RowBase {
  key: string;
  /** Depth, 1 at the top: aria-level. */
  level: number;
  /** Index of the row of the parent group, -1 at the top. */
  parent: number;
  /** Position among siblings (1-based) and their count: aria-posinset / aria-setsize. */
  posinset: number;
  setsize: number;
}

export interface GroupRow extends RowBase {
  kind: 'group';
  id: string;
  title: I18nText;
  color: string | null;
  /** Views shown inside, at any depth. */
  count: number;
  expanded: boolean;
}

export interface ViewRow extends RowBase {
  kind: 'view';
  entry: ViewEntry;
  /** Id of the parent group, `root` at the top. */
  group: string;
}

export type Row = GroupRow | ViewRow;

export const groupKey = (id: string): string => `g:${id}`;
export const viewKey = (id: string): string => `v:${id}`;

/**
 * The rows of the list: the tree of the list state (list-state.ts) in
 * order, a folded group keeping its header only. `shown`: the views that
 * pass the search and filters; while `filtering`, groups holding none of
 * them are left out (otherwise empty groups show, as legacy).
 */
export function treeRows(
  tree: readonly Node[],
  entries: ReadonlyMap<string, ViewEntry>,
  shown: ReadonlySet<string>,
  folded: (id: string, stored: boolean) => boolean,
  filtering: boolean,
): Row[] {
  const rows: Row[] = [];
  const count = (nodes: readonly Node[]): number =>
    nodes.reduce(
      (n, x) => n + (x.type === 'item' ? (shown.has(x.id) ? 1 : 0) : count(x.children)),
      0,
    );
  const walk = (nodes: readonly Node[], level: number, parent: number, group: string) => {
    const visible = nodes.filter((n) =>
      n.type === 'item'
        ? shown.has(n.id) && entries.has(n.id)
        : !filtering || count(n.children) > 0,
    );
    visible.forEach((n, i) => {
      const at = { level, parent, posinset: i + 1, setsize: visible.length };
      if (n.type === 'item') {
        const entry = entries.get(n.id) as ViewEntry;
        rows.push({ kind: 'view', key: viewKey(n.id), entry, group, ...at });
        return;
      }
      const expanded = !folded(n.entry.id, n.entry.collapsed);
      rows.push({
        kind: 'group',
        key: groupKey(n.entry.id),
        id: n.entry.id,
        title: n.entry.title,
        color: n.entry.color,
        count: count(n.children),
        expanded,
        ...at,
      });
      if (expanded) walk(n.children, level + 1, rows.length - 1, n.entry.id);
    });
  };
  walk(tree, 1, -1, ROOT);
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
export function navigate(
  rows: readonly Row[],
  index: number,
  key: string,
  dir: 'ltr' | 'rtl',
): NavAction | null {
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
      return rows[index + 1]?.parent === index ? { type: 'focus', index: index + 1 } : null;
    case back:
      if (row.kind === 'group' && row.expanded)
        return { type: 'expand', group: row.id, expanded: false };
      return row.parent >= 0 ? { type: 'focus', index: row.parent } : null;
    case ' ':
    case 'Enter':
      return row.kind === 'view'
        ? { type: 'toggle', id: row.entry.view.id }
        : { type: 'expand', group: row.id, expanded: !row.expanded };
    default:
      return null;
  }
}
