// SPDX-License-Identifier: GPL-3.0-or-later
// Local views kept in this browser (legacy `mx_storage.geojson`, localforage
// on IndexedDB), listed by project. Two stores: `views`, the light records
// (title, extent, attributes: read with the project), and `data`, each
// view's features as a GeoJSON Blob, read only when the view is shown or
// sent. A Blob comes out of IndexedDB as a handle: reading the list never
// parses or copies features on the main thread. Nothing leaves the
// browser; the upload tool sends one to the project (docs/uploads.md).
import type { LocalView } from '@/views/types';

import { DATA, NAME, openLocalDb, VERSION, VIEWS } from './db-open';

/** A stored local view, without its features. */
export interface LocalRecord {
  id: string;
  project: string;
  title: string;
  data: LocalView;
}

/** Where local views are kept (IndexedDB; an in-memory one in tests). */
export interface LocalViewsDb {
  /** The records of a project, without features. */
  list(project: string): Promise<LocalRecord[]>;
  /** A view's features (GeoJSON text); null when this browser has none. */
  data(id: string): Promise<Blob | null>;
  /** Keeps a view and its features, both or neither. */
  put(record: LocalRecord, data: Blob): Promise<void>;
  /** Removes a view and its features. */
  remove(id: string): Promise<void>;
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

/** The version of the store in this browser without opening it; null when the browser cannot say. */
async function versionOf(factory: IDBFactory): Promise<number | null> {
  if (typeof factory.databases !== 'function') return null;
  try {
    return (await factory.databases()).find((d) => d.name === NAME)?.version ?? 0;
  } catch {
    return null;
  }
}

/** Upgrades an older store in a worker (upgrade.worker.ts); rejects when it could not. */
export function upgradeInWorker(deadline = 120_000): Promise<void> {
  if (typeof Worker === 'undefined') return Promise.reject(new Error('no worker'));
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./upgrade.worker.ts', import.meta.url), { type: 'module' });
    const end = (ok: boolean) => {
      clearTimeout(timer);
      worker.terminate();
      if (ok) resolve();
      else reject(new Error('upgrade'));
    };
    const timer = setTimeout(() => end(false), deadline);
    worker.onmessage = (e: MessageEvent<{ ok: boolean }>) => end(e.data.ok);
    worker.onerror = () => end(false);
  });
}

/** Local views in IndexedDB; null where the browser has none (or refuses it: private modes). */
export function indexedDbLocalViews(
  factory: IDBFactory | undefined = globalThis.indexedDB,
  upgradeOld: () => Promise<void> = upgradeInWorker,
): LocalViewsDb | null {
  if (!factory) return null;
  let opened: Promise<IDBDatabase> | null = null;
  // An open request still queued behind another tab: later ones would queue behind it, unanswered.
  let queued = false;
  const open = (): Promise<IDBDatabase> => {
    if (!opened && queued) return Promise.reject(new Error('indexeddb blocked'));
    opened ??= (async () => {
      // An older store (or a browser that cannot say): upgraded in a worker first; here only as a last resort.
      const version = await versionOf(factory);
      if (version === null || (version > 0 && version < VERSION)) {
        try {
          await upgradeOld();
        } catch (e) {
          // Never the migration on the main thread where a worker could do it: views for the session, tried again next time.
          if (typeof Worker !== 'undefined') throw e;
        }
      }
      queued = true;
      return openLocalDb(
        factory,
        () => {
          opened = null;
        },
        () => {
          queued = false;
        },
      );
    })().catch((e: unknown) => {
      opened = null;
      throw e;
    });
    return opened;
  };
  return {
    async list(project) {
      const db = await open();
      const index = db.transaction(VIEWS, 'readonly').objectStore(VIEWS).index('project');
      return request(index.getAll(project) as IDBRequest<LocalRecord[]>);
    },
    async data(id) {
      const db = await open();
      const row = await request(
        db.transaction(DATA, 'readonly').objectStore(DATA).get(id) as IDBRequest<
          { blob: Blob } | undefined
        >,
      );
      return row?.blob ?? null;
    },
    async put(record, data) {
      const db = await open();
      const tx = db.transaction([VIEWS, DATA], 'readwrite');
      tx.objectStore(DATA).put({ id: record.id, blob: data });
      tx.objectStore(VIEWS).put(record);
      await done(tx);
    },
    async remove(id) {
      const db = await open();
      const tx = db.transaction([VIEWS, DATA], 'readwrite');
      tx.objectStore(VIEWS).delete(id);
      tx.objectStore(DATA).delete(id);
      await done(tx);
    },
  };
}

/** Local views in memory (tests, and browsers without IndexedDB: kept until the page closes). */
export function memoryLocalViews(): LocalViewsDb {
  const records = new Map<string, LocalRecord>();
  const blobs = new Map<string, Blob>();
  return {
    list: (project) =>
      Promise.resolve(
        [...records.values()].filter((r) => r.project === project).map((r) => structuredClone(r)),
      ),
    data: (id) => Promise.resolve(blobs.get(id) ?? null),
    put: (record, data) => {
      records.set(record.id, structuredClone(record));
      blobs.set(record.id, data);
      return Promise.resolve();
    },
    remove: (id) => {
      records.delete(id);
      blobs.delete(id);
      return Promise.resolve();
    },
  };
}
