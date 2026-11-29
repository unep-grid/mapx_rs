// SPDX-License-Identifier: GPL-3.0-or-later
// Upgrades an older local views store off the main thread (db.ts): version
// 1 kept each view's features in its record, read whole to move them out.
import { openLocalDb } from './db-open';

const scope = globalThis as unknown as { postMessage(value: unknown): void };

openLocalDb(indexedDB).then(
  (db) => {
    db.close();
    scope.postMessage({ ok: true });
  },
  () => scope.postMessage({ ok: false }),
);
