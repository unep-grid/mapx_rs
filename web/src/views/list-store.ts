// SPDX-License-Identifier: GPL-3.0-or-later
// The order of the views list for the panel (docs/views.md, "List order"):
// the project's state (served with its views), or this browser's own copy
// once the user reorders (saved at each change, per project, as legacy
// "Save this state locally"), with undo and a reset to the project's state.
// Groupless mode shows the views flat, in their order (legacy).
import { decodeState, type ListState, reconcile, type StateEntry } from './list-state';

export interface ListSnapshot {
  /** The state shown: the local copy, or the project's. */
  state: ListState;
  /** The project's state (what "reset" returns to). */
  original: ListState;
  /** The state shown is this browser's own copy. */
  local: boolean;
  canUndo: boolean;
  groupless: boolean;
}

export interface ListStore {
  subscribe(listener: () => void): () => void;
  getSnapshot(): ListSnapshot;
  /** A new list: the project, its state, its views (or none: a fixed list). */
  load(project: string | null, state: unknown, viewIds: readonly string[]): void;
  /** Applies a change (list-state.ts); saved locally, undoable. */
  apply(change: (state: ListState) => StateEntry[]): void;
  undo(): void;
  /** Back to the project's state; the local copy is dropped. */
  reset(): void;
  setGroupless(on: boolean): void;
  /** `state` is now the project's (saved by an admin): the local copy is dropped. */
  saved(state: ListState): void;
}

const HISTORY = 50;
const key = (project: string) => `mapx:views-state:${project}`;
const groupKey = (project: string) => `mapx:views-groupless:${project}`;

/** Storage that may throw (private mode, quota): every access guarded. */
export interface KeyValue {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function safe<T>(f: () => T, fallback: T): T {
  try {
    return f();
  } catch {
    return fallback;
  }
}

export function createListStore(
  storage: KeyValue | null = typeof localStorage === 'undefined' ? null : localStorage,
): ListStore {
  let project: string | null = null;
  let ids: readonly string[] = [];
  let snapshot: ListSnapshot = {
    state: [],
    original: [],
    local: false,
    canUndo: false,
    groupless: false,
  };
  let history: ListState[] = [];
  const listeners = new Set<() => void>();
  const emit = (next: ListSnapshot) => {
    snapshot = next;
    for (const l of listeners) l();
  };
  const store = (state: ListState | null) => {
    if (!project || !storage) return;
    const p = project;
    safe(
      () => (state ? storage.setItem(key(p), JSON.stringify(state)) : storage.removeItem(key(p))),
      undefined,
    );
  };
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    load(next, state, viewIds) {
      project = next;
      ids = viewIds;
      history = [];
      const original = reconcile(decodeState(state), viewIds);
      const saved = next && storage ? safe(() => storage.getItem(key(next)), null) : null;
      const decoded = saved ? decodeState(safe(() => JSON.parse(saved) as unknown, null)) : [];
      // A copy that does not decode (corrupt, emptied): the project's state, the copy dropped.
      if (saved && decoded.length === 0 && next && storage)
        safe(() => storage.removeItem(key(next)), undefined);
      const local = decoded.length > 0 ? reconcile(decoded, viewIds) : null;
      const groupless =
        next && storage ? safe(() => storage.getItem(groupKey(next)), null) === '1' : false;
      emit({
        state: local ?? original,
        original,
        local: local !== null,
        canUndo: false,
        groupless,
      });
    },
    apply(change) {
      const next = reconcile(change(snapshot.state), ids);
      history = [...history.slice(-(HISTORY - 1)), snapshot.state];
      store(next);
      emit({ ...snapshot, state: next, local: true, canUndo: true });
    },
    undo() {
      const previous = history.at(-1);
      if (!previous) return;
      history = history.slice(0, -1);
      store(previous);
      emit({ ...snapshot, state: previous, local: true, canUndo: history.length > 0 });
    },
    reset() {
      history = [];
      store(null);
      emit({ ...snapshot, state: snapshot.original, local: false, canUndo: false });
    },
    saved(state) {
      store(null);
      emit({ ...snapshot, state, original: state, local: false });
    },
    setGroupless(on) {
      if (project && storage) {
        const p = project;
        safe(
          () => (on ? storage.setItem(groupKey(p), '1') : storage.removeItem(groupKey(p))),
          undefined,
        );
      }
      emit({ ...snapshot, groupless: on });
    },
  };
}
