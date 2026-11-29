// SPDX-License-Identifier: GPL-3.0-or-later
// The app's notification center (center.ts): `notify()` and `task()` from
// anywhere; the bell panel lists them (NotificationPanel.tsx); new notes and
// job ends show a short toast as a preview (lib/toast.ts).
import { toast } from '@/lib/toast';

import { createCenter, type NotifyOptions, type TaskHandle } from './center';
import { indexedDbNotes } from './db';
import type { Note } from './types';

/** A short preview of a note: a toast (errors stay until closed). */
function previewToast(note: Note): void {
  toast({
    title: note.title,
    ...(note.description ? { description: note.description } : {}),
    ...(note.level === 'error' ? { variant: 'destructive' as const } : {}),
  });
}

export const notificationCenter = createCenter({ db: typeof window === 'undefined' ? null : indexedDbNotes(), preview: previewToast });

/** Something happened: listed in the panel, previewed. */
export const notify = (options: NotifyOptions): string => notificationCenter.notify(options);
/** A job starts: update it, add lines, end it (done / fail). */
export const task = (options: Parameters<typeof notificationCenter.task>[0]): TaskHandle => notificationCenter.task(options);

export type { NotifyOptions, TaskHandle } from './center';
export type { Level, Note } from './types';
