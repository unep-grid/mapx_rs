// SPDX-License-Identifier: GPL-3.0-or-later
// Filters and opacity of the active views (filters.ts), outside React like
// the active views (store.ts): the settings panel writes, the map follows.
// A view switched off forgets its filters, as legacy rebuilt it.
import { NO_FILTER, type ViewFilterState } from './filters';

export interface ViewFilters {
  subscribe(listener: () => void): () => void;
  /** Filtered views only; a new map on every change. */
  getSnapshot(): ReadonlyMap<string, ViewFilterState>;
  get(id: string): ViewFilterState;
  set(id: string, patch: Partial<ViewFilterState>): void;
  reset(id: string): void;
  /** Forgets the views not in `ids`. */
  retain(ids: ReadonlySet<string>): void;
}

const isDefault = (s: ViewFilterState): boolean =>
  s.legend.length === 0 &&
  s.values.length === 0 &&
  s.numeric === null &&
  s.time === null &&
  s.featureIds.length === 0 &&
  s.opacity === 1;

export function createViewFilters(): ViewFilters {
  let states: ReadonlyMap<string, ViewFilterState> = new Map();
  const listeners = new Set<() => void>();
  const commit = (next: Map<string, ViewFilterState>) => {
    states = next;
    for (const l of listeners) l();
  };
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => states,
    get: (id) => states.get(id) ?? NO_FILTER,
    set(id, patch) {
      const state = { ...(states.get(id) ?? NO_FILTER), ...patch };
      const next = new Map(states);
      if (isDefault(state)) next.delete(id);
      else next.set(id, state);
      commit(next);
    },
    reset(id) {
      if (!states.has(id)) return;
      const next = new Map(states);
      next.delete(id);
      commit(next);
    },
    retain(ids) {
      if ([...states.keys()].every((id) => ids.has(id))) return;
      commit(new Map([...states].filter(([id]) => ids.has(id))));
    },
  };
}
