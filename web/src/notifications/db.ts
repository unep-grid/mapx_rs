// SPDX-License-Identifier: GPL-3.0-or-later
// Notification history in this browser (legacy `notif_center`, localforage):
// one record per notification, by scope (a project id, or '' for the
// notifications of no project), newest first, at most HISTORY_MAX per scope.
import type { Note } from './types';

/** Notifications kept per scope. */
export const HISTORY_MAX = 1000;

export interface NotesDb {
  /** The `limit` newest notes of `scope` older than `before` (ms). */
  list(scope: string, before: number, limit: number): Promise<Note[]>;
  put(note: Note): Promise<void>;
  /** Removes the notes of `scope`. */
  clear(scope: string): Promise<void>;
  /** Keeps the HISTORY_MAX newest notes of `scope`. */
  prune(scope: string): Promise<void>;
}

export const scopeOf = (project: string | null): string => project ?? '';

const NAME = 'mapx-notifications';
const STORE = 'notes';
const INDEX = 'scope_at';

interface Stored extends Note {
  scope: string;
}


function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('indexeddb'));
    tx.onabort = () => reject(tx.error ?? new Error('indexeddb aborted'));
  });
}

/** Notes in IndexedDB; null where the browser has none. */
export function indexedDbNotes(factory: IDBFactory | undefined = globalThis.indexedDB): NotesDb | null {
  if (!factory) return null;
  let opened: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const r = factory.open(NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' }).createIndex(INDEX, ['scope', 'at']);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error ?? new Error('indexeddb'));
    }).catch((e: unknown) => {
      opened = null;
      throw e;
    });
    return opened;
  };
  /** Walks the notes of `scope` newest first, until `visit` says stop. */
  const walk = async (scope: string, before: number, mode: IDBTransactionMode, visit: (c: IDBCursorWithValue) => boolean): Promise<void> => {
    const db = await open();
    const tx = db.transaction(STORE, mode);
    const range = IDBKeyRange.bound([scope, -Infinity], [scope, before], false, true);
    const r = tx.objectStore(STORE).index(INDEX).openCursor(range, 'prev');
    await new Promise<void>((resolve, reject) => {
      r.onsuccess = () => {
        const c = r.result;
        if (!c || !visit(c)) return resolve();
        c.continue();
      };
      r.onerror = () => reject(r.error ?? new Error('indexeddb'));
    });
    await done(tx);
  };
  return {
    async list(scope, before, limit) {
      const out: Note[] = [];
      await walk(scope, before, 'readonly', (c) => {
        const { scope: _scope, ...note } = c.value as Stored;
        void _scope;
        out.push(note);
        return out.length < limit;
      });
      return out;
    },
    async put(note) {
      const db = await open();
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({ ...note, scope: scopeOf(note.project) } satisfies Stored);
      await done(tx);
    },
    async clear(scope) {
      await walk(scope, Infinity, 'readwrite', (c) => {
        c.delete();
        return true;
      });
    },
    async prune(scope) {
      let n = 0;
      await walk(scope, Infinity, 'readwrite', (c) => {
        n += 1;
        if (n > HISTORY_MAX) c.delete();
        return true;
      });
    },
  };
}

/** Notes in memory (tests). */
export function memoryNotes(): NotesDb & { all(): Note[] } {
  const notes = new Map<string, Note>();
  const of = (scope: string) => [...notes.values()].filter((n) => scopeOf(n.project) === scope).sort((a, b) => b.at - a.at);
  return {
    all: () => [...notes.values()],
    list: (scope, before, limit) => Promise.resolve(of(scope).filter((n) => n.at < before).slice(0, limit).map((n) => structuredClone(n))),
    put: (note) => {
      notes.set(note.id, structuredClone(note));
      return Promise.resolve();
    },
    clear: (scope) => {
      for (const n of of(scope)) notes.delete(n.id);
      return Promise.resolve();
    },
    prune: (scope) => {
      for (const n of of(scope).slice(HISTORY_MAX)) notes.delete(n.id);
      return Promise.resolve();
    },
  };
}
