// SPDX-License-Identifier: GPL-3.0-or-later
// Notifications (docs/design.md, "Notifications"): what happened, and jobs
// that run (with progress and steps), kept as a history.

export type Level = 'info' | 'success' | 'warning' | 'error';

/** A job's state; plain notifications have none. */
export type NoteState = 'running' | 'done' | 'failed' | 'interrupted';

/** One step or item of a job (legacy merged lines). */
export interface NoteLine {
  key: string;
  text: string;
  level: Level;
  /** 0–100; null: running, no percentage known. */
  progress?: number | null;
}

export interface Note {
  id: string;
  title: string;
  description?: string;
  level: Level;
  /** Created, ms since the epoch. */
  at: number;
  /** The project it belongs to; null: none (account, app). */
  project: string | null;
  state?: NoteState;
  /** 0–100; null: running, no percentage known. */
  progress?: number | null;
  lines: NoteLine[];
  read: boolean;
  /** `server`: a server job (an upload), shown from its own row, never stored here. */
  source: 'local' | 'server';
}
