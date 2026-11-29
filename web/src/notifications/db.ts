// SPDX-License-Identifier: GPL-3.0-or-later
// Notification history in this browser (legacy `notif_center`, localforage):
// one record per note, by scope (its owner and project, or no project),
// newest first, at most HISTORY_MAX per scope; and per scope the time it was
// last seen (unread notes are those changed later). Only the page that made
// a note writes it.
import type { Note } from './types';

/** Notes kept per scope. */
export const HISTORY_MAX = 1000;

/** A page position: notes strictly older than it. */
export type Cursor = readonly [at: number, id: string];

export interface NotesDb {
  /** The `limit` newest notes of `scope` older than `before` (null: from the newest). */
  list(scope: string, before: Cursor | null, limit: number): Promise<Note[]>;
  /** Notes of `scope` changed after `since`. */
  countChanged(scope: string, since: number): Promise<number>;
  put(note: Note): Promise<void>;
  clear(scope: string): Promise<void>;
  /** Keeps the HISTORY_MAX newest notes of `scope`. */
  prune(scope: string): Promise<void>;
  /** One note by id (a running job of another page, read again). */
  get(id: string): Promise<Note | null>;
  seen(scope: string): Promise<number>;
  setSeen(scope: string, at: number): Promise<void>;
}

/** The history scope of an owner in a project (null: the notes of no project). */
export const scopeOf = (owner: string, project: string | null): string =>
  `${owner}|${project ?? ''}`;

const NAME = 'mapx-notifications';
const NOTES = 'notes';
const SEEN = 'seen';
const BY_AT = 'scope_at_id';
const BY_CHANGE = 'scope_changed';

interface Stored extends Note {
  scope: string;
}

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('indexeddb'));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('indexeddb'));
    tx.onabort = () => reject(tx.error ?? new Error('indexeddb aborted'));
  });
}

const strip = ({ scope: _scope, ...note }: Stored): Note => {
  void _scope;
  return note;
};

/** Notes in IndexedDB; null where the browser has none. */
export function indexedDbNotes(
  factory: IDBFactory | undefined = globalThis.indexedDB,
): NotesDb | null {
  if (!factory) return null;
  let opened: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const r = factory.open(NAME, 2);
      r.onupgradeneeded = () => {
        // Version 1 (a development build) kept notes without an owner: dropped, never shown to anyone.
        for (const name of Array.from(r.result.objectStoreNames)) r.result.deleteObjectStore(name);
        const notes = r.result.createObjectStore(NOTES, { keyPath: 'id' });
        notes.createIndex(BY_AT, ['scope', 'at', 'id']);
        notes.createIndex(BY_CHANGE, ['scope', 'changedAt']);
        r.result.createObjectStore(SEEN, { keyPath: 'scope' });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error ?? new Error('indexeddb'));
    }).catch((e: unknown) => {
      opened = null;
      throw e;
    });
    return opened;
  };
  /** Walks the notes of `scope` newest first from `before`, until `visit` says stop. */
  const walk = async (
    scope: string,
    before: Cursor | null,
    mode: IDBTransactionMode,
    visit: (c: IDBCursorWithValue) => boolean,
  ): Promise<void> => {
    const db = await open();
    const tx = db.transaction(NOTES, mode);
    const upper = before ? [scope, before[0], before[1]] : [scope, Infinity, ''];
    const range = IDBKeyRange.bound([scope, -Infinity, ''], upper, false, before !== null);
    const r = tx.objectStore(NOTES).index(BY_AT).openCursor(range, 'prev');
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
        out.push(strip(c.value as Stored));
        return out.length < limit;
      });
      return out;
    },
    async countChanged(scope, since) {
      const db = await open();
      const range = IDBKeyRange.bound([scope, since], [scope, Infinity], true, false);
      return request(
        db.transaction(NOTES, 'readonly').objectStore(NOTES).index(BY_CHANGE).count(range),
      );
    },
    async put(note) {
      const db = await open();
      const tx = db.transaction(NOTES, 'readwrite');
      tx.objectStore(NOTES).put({
        ...note,
        scope: scopeOf(note.owner, note.project),
      } satisfies Stored);
      await done(tx);
    },
    async clear(scope) {
      await walk(scope, null, 'readwrite', (c) => {
        c.delete();
        return true;
      });
    },
    async prune(scope) {
      let n = 0;
      await walk(scope, null, 'readwrite', (c) => {
        n += 1;
        if (n > HISTORY_MAX) c.delete();
        return true;
      });
    },
    async get(id) {
      const db = await open();
      const r = await request(
        db.transaction(NOTES, 'readonly').objectStore(NOTES).get(id) as IDBRequest<
          Stored | undefined
        >,
      );
      return r ? strip(r) : null;
    },
    async seen(scope) {
      const db = await open();
      const r = await request(
        db.transaction(SEEN, 'readonly').objectStore(SEEN).get(scope) as IDBRequest<
          { at: number } | undefined
        >,
      );
      return r?.at ?? 0;
    },
    async setSeen(scope, at) {
      const db = await open();
      const tx = db.transaction(SEEN, 'readwrite');
      tx.objectStore(SEEN).put({ scope, at });
      await done(tx);
    },
  };
}

/** Notes in memory: tests, and browsers without IndexedDB (until the page closes). */
export function memoryNotes(): NotesDb & { all(): Note[] } {
  const notes = new Map<string, Note>();
  const seen = new Map<string, number>();
  const newer = (a: Note, b: Note) => b.at - a.at || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
  const of = (scope: string) =>
    [...notes.values()].filter((n) => scopeOf(n.owner, n.project) === scope).sort(newer);
  const older = (n: Note, c: Cursor) => n.at < c[0] || (n.at === c[0] && n.id < c[1]);
  return {
    all: () => [...notes.values()],
    list: (scope, before, limit) =>
      Promise.resolve(
        of(scope)
          .filter((n) => !before || older(n, before))
          .slice(0, limit)
          .map((n) => structuredClone(n)),
      ),
    countChanged: (scope, since) =>
      Promise.resolve(of(scope).filter((n) => n.changedAt > since).length),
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
    get: (id) => Promise.resolve(notes.has(id) ? structuredClone(notes.get(id) as Note) : null),
    seen: (scope) => Promise.resolve(seen.get(scope) ?? 0),
    setSeen: (scope, at) => {
      seen.set(scope, at);
      return Promise.resolve();
    },
  };
}
