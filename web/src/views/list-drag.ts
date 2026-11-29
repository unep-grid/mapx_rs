// SPDX-License-Identifier: GPL-3.0-or-later
// Drag and drop in the views list (docs/views.md, "List order"): where a
// dragged view or group would land, and the move that drops it there.
import {
  type ListState,
  moveTo,
  parentOf,
  sameOrder,
  siblingsOf,
  type StateEntry,
} from './list-state';
import type { Row } from './model';

export type Where = 'before' | 'after' | 'into';

export interface Drop {
  /** Index of the row the pointer is over. */
  index: number;
  where: Where;
}

/** The id of a row: a view's id or a group's. */
export const rowId = (row: Row): string => (row.kind === 'view' ? row.entry.view.id : row.id);

/**
 * The drop under `y` (list content coordinates) among the rendered rows
 * (`placed`: index, start, size): over a view, before or after it by half;
 * over a group, before it on its top quarter, else into it (first).
 */
export function dropAt(
  rows: readonly Row[],
  placed: readonly { index: number; start: number; size: number }[],
  y: number,
): Drop | null {
  const at = placed.find((p) => y >= p.start && y < p.start + p.size);
  const row = at ? rows[at.index] : undefined;
  if (!at || !row) return null;
  const f = (y - at.start) / at.size;
  if (row.kind === 'group') return { index: at.index, where: f < 0.25 ? 'before' : 'into' };
  return { index: at.index, where: f < 0.5 ? 'before' : 'after' };
}

/** The state with `dragged` dropped at `drop`, or null when nothing moves. */
export function dropMove(
  state: ListState,
  rows: readonly Row[],
  dragged: string,
  drop: Drop,
): StateEntry[] | null {
  const row = rows[drop.index];
  if (!row) return null;
  const target = rowId(row);
  if (target === dragged) return null;
  const changed = (next: StateEntry[]) => (sameOrder(next, state) ? null : next);
  if (drop.where === 'into') return changed(moveTo(state, dragged, target, 0));
  const siblings = siblingsOf(state, target).filter((id) => id !== dragged);
  const index = siblings.indexOf(target) + (drop.where === 'after' ? 1 : 0);
  return changed(moveTo(state, dragged, parentOf(state, target), index));
}
