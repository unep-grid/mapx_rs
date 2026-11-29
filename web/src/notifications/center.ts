// SPDX-License-Identifier: GPL-3.0-or-later
// The notification center (legacy `notif_center/nc.js`), outside React so it
// can be called from anywhere: `notify()` for what happened, `task()` for a
// job that runs (progress, steps, an end). The notes of the open project and
// those of no project are listed, newest first, PAGE at a time; they are kept
// in this browser (db.ts). Server jobs (uploads) come from their own rows
// (server-jobs.ts) and are never stored here. Each new note, and the end of
// a job, can show a short preview (a toast).
import { HISTORY_MAX, type NotesDb, scopeOf } from './db';
import type { Level, Note, NoteLine, NoteState } from './types';

/** Notes shown at first, and added by each "older" step. */
export const PAGE = 20;
/** A running job is written to the history at most this often (progress). */
const PERSIST_EVERY_MS = 1000;

export interface NotifyOptions {
  title: string;
  description?: string;
  level?: Level;
  /** The project it belongs to; default: the open one. Null: none (account, app). */
  project?: string | null;
  /** Shows a short preview (default true). */
  preview?: boolean;
  /** Kept in the history (default true; false for passing hints: "coming soon"). */
  history?: boolean;
}

export interface TaskHandle {
  readonly id: string;
  update(patch: { title?: string; description?: string; progress?: number | null; level?: Level }): void;
  /** Adds or replaces the line `key` (a step, a file of a batch). */
  line(key: string, text: string, options?: { level?: Level; progress?: number | null }): void;
  /** The job ended well (a preview unless `preview: false`). */
  done(patch?: { title?: string; description?: string; level?: Level; preview?: boolean }): void;
  /** The job failed. */
  fail(patch?: { title?: string; description?: string; preview?: boolean }): void;
}

export interface CenterSnapshot {
  /** Newest first: server jobs and the notes of this browser. */
  notes: readonly Note[];
  unread: number;
  /** Jobs running now. */
  running: number;
  /** Older notes can be loaded. */
  more: boolean;
}

export interface Center {
  subscribe(listener: () => void): () => void;
  getSnapshot(): CenterSnapshot;
  setProject(project: string | null): void;
  loadMore(): Promise<void>;
  notify(options: NotifyOptions): string;
  task(options: Omit<NotifyOptions, 'history'>): TaskHandle;
  /** Everything listed has been seen (the panel opened). */
  markRead(): void;
  /** Removes the history of the open project and of no project (server jobs stay). */
  clear(): Promise<void>;
  /** The server jobs of `project` (server-jobs.ts). */
  setServerNotes(project: string, notes: readonly Note[]): void;
}

export interface CenterOptions {
  db: NotesDb | null;
  preview?: (note: Note) => void;
  now?: () => number;
}

const newestFirst = (a: Note, b: Note) => b.at - a.at;

export function createCenter({ db, preview = () => {}, now = Date.now }: CenterOptions): Center {
  let project: string | null = null;
  /** Notes of this browser in the scope shown (loaded or created), newest first. */
  let local: Note[] = [];
  let server: { project: string; notes: readonly Note[] } | null = null;
  const seenServer = new Set<string>();
  let more = false;
  let snapshot: CenterSnapshot = { notes: [], unread: 0, running: 0, more: false };
  const listeners = new Set<() => void>();
  /** Jobs started here and still running: updates reach them whatever is shown. */
  const live = new Map<string, Note>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Notes kept out of the history (passing hints). */
  const passing = new Set<string>();
  let counter = 0;
  /** Strictly increasing creation times: "older than" pages never skip a note made in the same millisecond. */
  let lastAt = 0;
  let created = 0;
  let generation = 0;

  const emit = () => {
    const serverNotes = server && server.project === project ? server.notes.map((n) => ({ ...n, read: seenServer.has(n.id) })) : [];
    const notes = [...serverNotes, ...local].sort(newestFirst);
    snapshot = {
      notes,
      unread: notes.filter((n) => !n.read).length,
      running: notes.filter((n) => n.state === 'running').length,
      more,
    };
    for (const l of listeners) l();
  };

  const write = (note: Note) => {
    const t = timers.get(note.id);
    if (t) clearTimeout(t);
    timers.delete(note.id);
    void db?.put(note).catch(() => {});
  };
  /** Writes a note now (created, ended) or soon (progress). */
  const persist = (note: Note, now = false) => {
    if (!db || passing.has(note.id)) return;
    if (now) return write(note);
    if (timers.has(note.id)) return;
    timers.set(
      note.id,
      setTimeout(() => {
        timers.delete(note.id);
        const latest = live.get(note.id) ?? local.find((n) => n.id === note.id);
        if (latest) write(latest);
      }, PERSIST_EVERY_MS),
    );
  };

  /** Replaces a note wherever it is held. */
  const replace = (next: Note) => {
    if (next.state === 'running') live.set(next.id, next);
    else live.delete(next.id);
    if (local.some((n) => n.id === next.id)) local = local.map((n) => (n.id === next.id ? next : n));
    emit();
  };

  const shown = (p: string | null) => p === null || p === project;

  const add = (note: Note, keep: boolean) => {
    if (shown(note.project)) local = [note, ...local];
    if (note.state === 'running') live.set(note.id, note);
    if (!keep) passing.add(note.id);
    else {
      persist(note, true);
      created += 1;
      // Pruned now and then: a long session keeps at most HISTORY_MAX per scope.
      if (created % 20 === 0) void db?.prune(scopeOf(note.project)).catch(() => {});
    }
    emit();
  };

  const make = (o: NotifyOptions, state?: NoteState): Note => {
    counter += 1;
    const at = Math.max(now(), lastAt + 1);
    lastAt = at;
    return {
      id: `n-${at.toString(36)}-${counter}`,
      title: o.title,
      ...(o.description ? { description: o.description } : {}),
      level: o.level ?? 'info',
      at,
      project: o.project === undefined ? project : o.project,
      ...(state ? { state, progress: null } : {}),
      lines: [],
      read: false,
      source: 'local',
    };
  };

  /** Loads PAGE notes older than `before` from both scopes. */
  const load = async (before: number): Promise<Note[]> => {
    if (!db) return [];
    const scopes = project === null ? [''] : [scopeOf(project), ''];
    const lists = await Promise.all(scopes.map((s) => db.list(s, before, PAGE).catch(() => [] as Note[])));
    const all = lists.flat().sort(newestFirst);
    more = lists.some((l) => l.length === PAGE) || all.length > PAGE;
    // Running here before: the page that ran them was closed.
    return all.slice(0, PAGE).map((n) => {
      if (n.state !== 'running' || live.has(n.id)) return live.get(n.id) ?? n;
      const stopped: Note = { ...n, state: 'interrupted', progress: undefined };
      write(stopped);
      return stopped;
    });
  };

  const center: Center = {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    setProject(next) {
      if (next === project && generation > 0) return;
      // Writes still waiting go first: the history read next must hold them.
      for (const id of [...timers.keys()]) {
        const latest = live.get(id) ?? local.find((n) => n.id === id);
        if (latest) write(latest);
      }
      project = next;
      generation += 1;
      const mine = generation;
      // What runs or was created in this page and belongs here stays at once.
      local = [...live.values()].filter((n) => shown(n.project)).sort(newestFirst);
      more = false;
      emit();
      void load(Infinity).then((loaded) => {
        if (mine !== generation) return;
        const ids = new Set(local.map((n) => n.id));
        local = [...local, ...loaded.filter((n) => !ids.has(n.id))].sort(newestFirst);
        emit();
      });
    },
    async loadMore() {
      const oldest = local.at(-1)?.at ?? Infinity;
      const mine = generation;
      const loaded = await load(oldest);
      if (mine !== generation) return;
      const ids = new Set(local.map((n) => n.id));
      local = [...local, ...loaded.filter((n) => !ids.has(n.id))].sort(newestFirst);
      emit();
    },
    notify(o) {
      const note = make(o);
      add(note, o.history !== false);
      if (o.preview !== false) preview(note);
      return note.id;
    },
    task(o) {
      let note = make(o, 'running');
      add(note, true);
      if (o.preview === true) preview(note);
      const set = (patch: Partial<Note>, now = false) => {
        // A job ended stays ended.
        if (note.state !== 'running') return;
        note = { ...note, ...patch, read: patch.state && patch.state !== 'running' ? false : note.read };
        replace(note);
        persist(note, now);
      };
      return {
        id: note.id,
        update: (patch) => set(patch),
        line(key, text, options) {
          const line: NoteLine = { key, text, level: options?.level ?? 'info', ...(options && 'progress' in options ? { progress: options.progress } : {}) };
          const lines = note.lines.some((l) => l.key === key) ? note.lines.map((l) => (l.key === key ? line : l)) : [...note.lines, line];
          set({ lines });
        },
        done(patch) {
          if (note.state !== 'running') return;
          set({ ...patch, state: 'done', progress: undefined, level: patch?.level ?? 'success' }, true);
          if (patch?.preview !== false) preview(note);
        },
        fail(patch) {
          if (note.state !== 'running') return;
          set({ ...patch, state: 'failed', progress: undefined, level: 'error' }, true);
          if (patch?.preview !== false) preview(note);
        },
      };
    },
    markRead() {
      if (snapshot.unread === 0) return;
      local = local.map((n) => {
        if (n.read) return n;
        const read = { ...n, read: true };
        if (live.has(n.id)) live.set(n.id, read);
        persist(read);
        return read;
      });
      for (const n of server?.notes ?? []) seenServer.add(n.id);
      emit();
    },
    async clear() {
      // Running jobs stay: they still report.
      local = local.filter((n) => live.has(n.id));
      more = false;
      emit();
      if (!db) return;
      const scopes = project === null ? [''] : [scopeOf(project), ''];
      await Promise.all(scopes.map((s) => db.clear(s).catch(() => {})));
      for (const n of live.values()) persist(n, true);
    },
    setServerNotes(p, notes) {
      // A job seen once and then changing state is new again.
      const before = new Map((server?.project === p ? server.notes : []).map((n) => [n.id, n.state]));
      for (const n of notes) if (before.has(n.id) && before.get(n.id) !== n.state) seenServer.delete(n.id);
      server = { project: p, notes };
      emit();
    },
  };
  return center;
}

export { HISTORY_MAX };
