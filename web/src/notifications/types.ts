// SPDX-License-Identifier: GPL-3.0-or-later
// Notifications (docs/design.md, "Notifications"): what happened, and jobs
// that run (with progress and steps), kept as a history per user.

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
  /** Who it belongs to: a user (`u<id>`) or `anon`. */
  owner: string;
  title: string;
  description?: string;
  level: Level;
  /** Created, ms since the epoch. */
  at: number;
  /** Last news to tell (created, ended): unread when later than the scope was seen. */
  changedAt: number;
  /** The project it belongs to; null: none (account, app). */
  project: string | null;
  state?: NoteState;
  /** 0–100; null: running, no percentage known. */
  progress?: number | null;
  /** A running job's last sign of life (its page writes it): a quiet one was stopped. */
  beat?: number;
  lines: NoteLine[];
  /** `server`: a server job (an upload), shown from its own row, never stored here. */
  source: 'local' | 'server';
}

/** A note as listed: with its read state. */
export interface ShownNote extends Note {
  read: boolean;
  /** Unread when the panel opened, or arrived since: marked "New" while it stays open. */
  fresh: boolean;
}
