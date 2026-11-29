// SPDX-License-Identifier: GPL-3.0-or-later
// The order of the views list (docs/views.md, "List order"), legacy
// `nested_list`: one flat list in order, items (views) and groups, each with
// the id of its parent group (`root` at the top), groups with a title, a
// colour and a folded flag. Pure functions: the list store keeps the
// history, the panel draws the rows.
import type { I18nText } from './types';

export const ROOT = 'root';

export type StateEntry =
  | { id: string; type: 'item'; group: string }
  | {
      id: string;
      type: 'group';
      group: string;
      title: I18nText;
      color: string | null;
      collapsed: boolean;
      date?: number;
    };

export type ListState = readonly StateEntry[];

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** A state from the API or storage, as untrusted: bad entries dropped, parents fixed to `root`. */
export function decodeState(raw: unknown): StateEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const groups = new Set([ROOT]);
  const out: StateEntry[] = [];
  for (const e of raw) {
    if (
      !isObject(e) ||
      typeof e.id !== 'string' ||
      !ID.test(e.id) ||
      e.id === ROOT ||
      seen.has(e.id)
    )
      continue;
    const group = typeof e.group === 'string' && groups.has(e.group) ? e.group : ROOT;
    seen.add(e.id);
    if (e.type === 'group') {
      const title: Record<string, string> = {};
      if (isObject(e.title))
        for (const [k, v] of Object.entries(e.title))
          if (typeof v === 'string' && v.trim()) title[k] = v.trim();
      groups.add(e.id);
      out.push({
        id: e.id,
        type: 'group',
        group,
        title,
        color: typeof e.color === 'string' && HEX.test(e.color) ? e.color : null,
        collapsed: e.collapsed === true,
        ...(typeof e.date === 'number' || typeof e.date === 'string'
          ? { date: Number(e.date) || undefined }
          : {}),
      });
    } else if (e.type === 'item') {
      out.push({ id: e.id, type: 'item', group });
    }
  }
  return out;
}

/**
 * The state for the views listed now: views missing from the state go at
 * the top of the root (new views first, as legacy). Items of views not
 * listed stay, hidden (`treeRows`): a view the caller may not read keeps
 * its place when an admin saves; the API drops views deleted.
 */
export function reconcile(state: ListState, viewIds: readonly string[]): StateEntry[] {
  const known = new Set(state.filter((e) => e.type === 'item').map((e) => e.id));
  const missing: StateEntry[] = viewIds
    .filter((id) => !known.has(id))
    .map((id) => ({ id, type: 'item', group: ROOT }));
  return [...missing, ...state];
}

export type Node =
  | { type: 'group'; entry: Extract<StateEntry, { type: 'group' }>; children: Node[] }
  | { type: 'item'; id: string };

/** The tree of a state, in order. */
export function toTree(state: ListState): Node[] {
  const root: Node[] = [];
  const byGroup = new Map<string, Node[]>([[ROOT, root]]);
  for (const e of state) {
    const siblings = byGroup.get(e.group) ?? root;
    if (e.type === 'group') {
      const children: Node[] = [];
      byGroup.set(e.id, children);
      siblings.push({ type: 'group', entry: e, children });
    } else siblings.push({ type: 'item', id: e.id });
  }
  return root;
}

/** The state of a tree: depth first, in order (the stored shape). */
export function fromTree(nodes: readonly Node[], group = ROOT): StateEntry[] {
  return nodes.flatMap((n) =>
    n.type === 'group'
      ? [{ ...n.entry, group }, ...fromTree(n.children, n.entry.id)]
      : [{ id: n.id, type: 'item' as const, group }],
  );
}

/** Ids of an entry and of everything inside it (a group's subtree). */
function subtree(state: ListState, id: string): Set<string> {
  const out = new Set([id]);
  for (const e of state) if (out.has(e.group)) out.add(e.id);
  return out;
}

export const parentOf = (state: ListState, id: string): string =>
  state.find((e) => e.id === id)?.group ?? ROOT;

/** Siblings of `id` in order (ids). */
export function siblingsOf(state: ListState, id: string): string[] {
  const parent = parentOf(state, id);
  return state.filter((e) => e.group === parent).map((e) => e.id);
}

/**
 * Moves `id` (with its subtree) to `parent`, at `index` among its new
 * siblings (clamped). A group never moves into itself or its subtree.
 */
export function moveTo(state: ListState, id: string, parent: string, index: number): StateEntry[] {
  const moving = subtree(state, id);
  // Only into the root or a group (never into itself or its subtree).
  if (
    moving.has(parent) ||
    (parent !== ROOT && !state.some((e) => e.id === parent && e.type === 'group'))
  )
    return [...state];
  const tree = toTree(state);
  let taken: Node | null = null;
  const take = (nodes: Node[]): Node[] =>
    nodes.flatMap((n): Node[] => {
      if ((n.type === 'item' && n.id === id) || (n.type === 'group' && n.entry.id === id)) {
        taken = n;
        return [];
      }
      return n.type === 'group' ? [{ ...n, children: take(n.children) }] : [n];
    });
  const rest = take(tree);
  if (!taken) return [...state];
  const put = (nodes: Node[], here: string): Node[] => {
    if (here === parent) {
      const at = Math.max(0, Math.min(index, nodes.length));
      return [...nodes.slice(0, at), taken as Node, ...nodes.slice(at)];
    }
    return nodes.map((n) =>
      n.type === 'group' ? { ...n, children: put(n.children, n.entry.id) } : n,
    );
  };
  return fromTree(put(rest, ROOT));
}

export type Move = 'top' | 'up' | 'down' | 'bottom';

/** Legacy move top / up / down / bottom among its siblings. */
export function move(state: ListState, id: string, where: Move): StateEntry[] {
  const siblings = siblingsOf(state, id);
  const at = siblings.indexOf(id);
  const index =
    where === 'top' ? 0 : where === 'bottom' ? siblings.length : where === 'up' ? at - 1 : at + 2;
  if ((where === 'up' && at === 0) || (where === 'down' && at === siblings.length - 1))
    return [...state];
  // Positions count the siblings before the move; moving down skips itself.
  return moveTo(
    state,
    id,
    parentOf(state, id),
    where === 'down' || where === 'bottom' ? index - 1 : index,
  );
}

/** A new group in `parent` (at the top, as legacy), holding `item` when given. */
export function addGroup(
  state: ListState,
  parent: string,
  id: string,
  title: I18nText,
  item?: string,
): StateEntry[] {
  const group: StateEntry = {
    id,
    type: 'group',
    group: parent,
    title,
    color: null,
    collapsed: false,
    date: Date.now(),
  };
  const parentAt = parent === ROOT ? -1 : state.findIndex((e) => e.id === parent);
  const next = [...state.slice(0, parentAt + 1), group, ...state.slice(parentAt + 1)];
  return item ? moveTo(next, item, id, 0) : next;
}

/** Removes a group; what it holds goes to its parent, in its place (legacy). */
export function removeGroup(state: ListState, id: string): StateEntry[] {
  const parent = parentOf(state, id);
  return state
    .filter((e) => e.id !== id)
    .map((e) => (e.group === id ? { ...e, group: parent } : e));
}

export function updateGroup(
  state: ListState,
  id: string,
  patch: Partial<{ title: I18nText; color: string | null; collapsed: boolean }>,
): StateEntry[] {
  return state.map((e) => (e.id === id && e.type === 'group' ? { ...e, ...patch } : e));
}

export type SortBy = 'text_asc' | 'text_desc' | 'date_asc' | 'date_desc';

/**
 * Sorts the children of `group` (legacy sort within a group): by `text`
 * (the title of a view or a group) or by `date` (the modification of a
 * view, the creation of a group; new first for `date_asc`, as legacy).
 */
export function sortGroup(
  state: ListState,
  group: string,
  by: SortBy,
  text: (e: StateEntry) => string,
  date: (e: StateEntry) => number,
  lang: string,
): StateEntry[] {
  const collator = new Intl.Collator(lang, { sensitivity: 'base', numeric: true });
  const tree = toTree(state);
  const cmp = (a: Node, b: Node): number => {
    const ea = entryOf(state, a);
    const eb = entryOf(state, b);
    if (!ea || !eb) return 0;
    switch (by) {
      case 'text_asc':
        return collator.compare(text(ea), text(eb));
      case 'text_desc':
        return collator.compare(text(eb), text(ea));
      case 'date_asc':
        return date(eb) - date(ea);
      case 'date_desc':
        return date(ea) - date(eb);
    }
  };
  const sortIn = (nodes: Node[], here: string): Node[] =>
    here === group
      ? [...nodes].sort(cmp)
      : nodes.map((n) =>
          n.type === 'group' ? { ...n, children: sortIn(n.children, n.entry.id) } : n,
        );
  return fromTree(sortIn(tree, ROOT));
}

function entryOf(state: ListState, n: Node): StateEntry | undefined {
  const id = n.type === 'item' ? n.id : n.entry.id;
  return state.find((e) => e.id === id);
}

/** A new group id, as legacy (`li_` and random letters). */
export function newGroupId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return `li_${[...bytes].map((b) => (b % 36).toString(36)).join('')}`;
}

/** Two states in the same order with the same parents (a move that moved nothing). */
export const sameOrder = (a: ListState, b: ListState): boolean =>
  a.length === b.length && a.every((e, i) => e.id === b[i]?.id && e.group === b[i]?.group);
