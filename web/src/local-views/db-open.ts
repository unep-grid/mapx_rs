// SPDX-License-Identifier: GPL-3.0-or-later
// Opening (and upgrading) the local views store (db.ts), apart so the
// upgrade worker (upgrade.worker.ts) runs it without the rest.
import type { LocalView } from '@/views/types';

import type { LocalRecord } from './db';

export const NAME = 'mapx-local-views';
export const VERSION = 2;
export const VIEWS = 'views';
export const DATA = 'data';

/**
 * Version 1 kept the features in the record (`data.geojson`): moved to
 * the data store, once, in the upgrade. That reads old records whole, so
 * it runs in a worker (upgrade.worker.ts) where the browser has one.
 */
function upgrade(db: IDBDatabase, tx: IDBTransaction, from: number): void {
  if (from < 1) db.createObjectStore(VIEWS, { keyPath: 'id' }).createIndex('project', 'project');
  if (from < 2) {
    const data = db.createObjectStore(DATA, { keyPath: 'id' });
    if (from < 1) return;
    const cursor = tx.objectStore(VIEWS).openCursor();
    cursor.onsuccess = () => {
      const c = cursor.result;
      if (!c) return;
      const record = c.value as LocalRecord & { data: LocalView & { geojson?: unknown } };
      const { geojson, ...light } = record.data;
      if (geojson !== undefined) {
        data.put({
          id: record.id,
          blob: new Blob([JSON.stringify(geojson)], { type: 'application/geo+json' }),
        });
        c.update({ ...record, data: light });
      }
      c.continue();
    };
  }
}

/** How long an open waits for other tabs holding an older version (then: views for the session). */
export const BLOCKED_MS = 5000;

/**
 * Opens the store at the current version, upgrading it (in this thread). An
 * open another tab blocks fails after `BLOCKED_MS` (its request stays
 * queued: `onSettled` when it ends); `onClose` when another tab upgrades it
 * later.
 */
export function openLocalDb(
  factory: IDBFactory,
  onClose: () => void = () => {},
  onSettled: () => void = () => {},
): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const r = factory.open(NAME, VERSION);
    let late = false;
    // Waiting from the start (a request queued behind another may never be told it is blocked); not once it upgrades.
    const timer = setTimeout(() => {
      late = true;
      reject(new Error('indexeddb blocked'));
    }, BLOCKED_MS);
    r.onupgradeneeded = (e) => {
      clearTimeout(timer);
      if (r.transaction) upgrade(r.result, r.transaction, e.oldVersion);
    };
    r.onsuccess = () => {
      clearTimeout(timer);
      onSettled();
      if (late) {
        r.result.close();
        return;
      }
      // Another tab upgrading: let it, open again on the next call.
      r.result.onversionchange = () => {
        r.result.close();
        onClose();
      };
      resolve(r.result);
    };
    r.onerror = () => {
      clearTimeout(timer);
      onSettled();
      reject(r.error ?? new Error('indexeddb'));
    };
  });
}
