// SPDX-License-Identifier: GPL-3.0-or-later
// Local views kept in this browser (legacy `mx_storage.geojson`, localforage
// on IndexedDB): one record per view, listed by project. Nothing leaves the
// browser; the upload tool sends one to the project (docs/uploads.md).
import type { LocalView } from '@/views/types';

/** A stored local view. */
export interface LocalRecord {
  id: string;
  project: string;
  title: string;
  data: LocalView;
}

/** Where local views are kept (IndexedDB; an in-memory one in tests). */
export interface LocalViewsDb {
  list(project: string): Promise<LocalRecord[]>;
  put(record: LocalRecord): Promise<void>;
  remove(id: string): Promise<void>;
}

const NAME = 'mapx-local-views';
const STORE = 'views';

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

/** Local views in IndexedDB; null where the browser has none (or refuses it: private modes). */
export function indexedDbLocalViews(factory: IDBFactory | undefined = globalThis.indexedDB): LocalViewsDb | null {
  if (!factory) return null;
  let opened: Promise<IDBDatabase> | null = null;
  const open = (): Promise<IDBDatabase> => {
    opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const r = factory.open(NAME, 1);
      r.onupgradeneeded = () => {
        const store = r.result.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex('project', 'project');
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error ?? new Error('indexeddb'));
    }).catch((e: unknown) => {
      opened = null;
      throw e;
    });
    return opened;
  };
  return {
    async list(project) {
      const db = await open();
      const index = db.transaction(STORE, 'readonly').objectStore(STORE).index('project');
      return request(index.getAll(project) as IDBRequest<LocalRecord[]>);
    },
    async put(record) {
      const db = await open();
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(record);
      await done(tx);
    },
    async remove(id) {
      const db = await open();
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id);
      await done(tx);
    },
  };
}

/** Local views in memory (tests, and browsers without IndexedDB: kept until the page closes). */
export function memoryLocalViews(): LocalViewsDb {
  const records = new Map<string, LocalRecord>();
  return {
    list: (project) => Promise.resolve([...records.values()].filter((r) => r.project === project)),
    put: (record) => {
      records.set(record.id, structuredClone(record));
      return Promise.resolve();
    },
    remove: (id) => {
      records.delete(id);
      return Promise.resolve();
    },
  };
}
