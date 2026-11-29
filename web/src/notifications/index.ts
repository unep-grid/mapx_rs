// SPDX-License-Identifier: GPL-3.0-or-later
// The app's notification center (center.ts): `notify()` and `task()` from
// anywhere; the bell panel (NotificationPanel.tsx) is the one place they show.
import { createCenter, type NotifyOptions, type TaskHandle } from './center';
import { indexedDbNotes, memoryNotes } from './db';

/** History in IndexedDB; without it, in memory until the page closes. */
export const notificationCenter = createCenter({
  db: (typeof window === 'undefined' ? null : indexedDbNotes()) ?? memoryNotes(),
});

/** Something happened: listed in the panel, which opens on it. */
export const notify = (options: NotifyOptions): string => notificationCenter.notify(options);
/** A job starts: update it, add lines, end it (done / fail). */
export const task = (options: Parameters<typeof notificationCenter.task>[0]): TaskHandle =>
  notificationCenter.task(options);

export type { NotifyOptions, TaskHandle } from './center';
export type { Level, Note } from './types';
