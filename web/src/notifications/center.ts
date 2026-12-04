// SPDX-License-Identifier: GPL-3.0-or-later
// The notification center (legacy `notif_center/nc.js`), outside React so it
// can be called from anywhere: `notify()` for what happened, `task()` for a
// job that runs (progress, steps, an end). Notes belong to their owner (the
// signed-in user, or anon) and project; the panel lists those of the open
// project and of no project, newest first, PAGE per scope at a time. They are
// kept in this browser (db.ts). Server jobs (uploads) come from their own
// rows (server-jobs.ts) and are never stored here. A new note, the end of a
// job, and a server job's end reveal the panel and are announced: the panel
// is the one place they show (no toasts).
import { HISTORY_MAX, type Cursor, type NotesDb, scopeOf } from './db';
import type { Level, Note, NoteLine, NoteState, ShownNote } from './types';

/** Notes loaded per scope at first, and by each "older" step. */
export const PAGE = 20;
/** A running job is written to the history at most this often (progress). */
const PERSIST_EVERY_MS = 1000;
/** Running jobs write a sign of life this often; quiet three times as long, they were stopped. */
export const BEAT_MS = 10_000;
const STALE_MS = 3 * BEAT_MS;

export interface NotifyOptions {
  title: string;
  description?: string;
  level?: Level;
  /** The project it belongs to; default: the open one. Null: none (account, app). */
  project?: string | null;
  /** Opens the panel on it (default true). */
  reveal?: boolean;
  /** Kept in the history (default true; false for passing hints: "coming soon"). */
  history?: boolean;
  /** Who it is for: default the current owner; a late answer passes the owner its action started with. */
  owner?: string;
}

export interface TaskHandle {
  readonly id: string;
  update(patch: {
    title?: string;
    description?: string;
    progress?: number | null;
    level?: Level;
  }): void;
  /** Adds or replaces the line `key` (a step, a file of a batch). */
  line(key: string, text: string, options?: { level?: Level; progress?: number | null }): void;
  /** The job ended well. */
  done(patch?: { title?: string; description?: string; level?: Level }): void;
  /** The job failed. */
  fail(patch?: { title?: string; description?: string }): void;
}

/** The last thing to say aloud (the panel's live region). */
export interface Announcement {
  seq: number;
  text: string;
  level: Level;
}

export interface CenterSnapshot {
  /** Newest first: server jobs and the notes of this browser. */
  notes: readonly ShownNote[];
  unread: number;
  /** Jobs running now. */
  running: number;
  /** Older notes can be loaded. */
  more: boolean;
  announcement: Announcement | null;
  /** Counts reveals: the panel opens when it grows. */
  reveals: number;
  /** The note last revealed (highlighted). */
  revealed: string | null;
}

export interface Center {
  subscribe(listener: () => void): () => void;
  getSnapshot(): CenterSnapshot;
  /** Who and which project: the owner is null until the session is known (nothing shown). */
  setScope(owner: string | null, project: string | null): void;
  loadMore(): Promise<void>;
  notify(options: NotifyOptions): string;
  task(options: Omit<NotifyOptions, 'history'>): TaskHandle;
  /** Everything listed has been seen (the panel is open). */
  markRead(): void;
  /** The panel opens (true) or closes: notes unread at its opening, and new ones, stay "New" while open. */
  viewing(open: boolean): void;
  /** Removes the history of the open project and of no project (running jobs and server jobs stay). */
  clear(): Promise<void>;
  /** The server jobs of `project` for the current owner (server-jobs.ts). */
  setServerNotes(project: string, notes: readonly Note[]): void;
  /** The owner now (null before a scope is set). */
  owner(): string | null;
  /** The project now. */
  project(): string | null;
}

export interface CenterOptions {
  db: NotesDb;
  now?: () => number;
  /** Ids of new notes (default: random UUIDs). */
  newId?: () => string;
}

const newestFirst = (a: Note, b: Note) => b.at - a.at || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
const randomId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random()}`;

export function createCenter({ db, now = Date.now, newId = randomId }: CenterOptions): Center {
  let owner: string | null = null;
  let project: string | null = null;
  let generation = 0;
  /** Notes of the scopes shown (loaded or made here), newest first. */
  let local: Note[] = [];
  /** Where each scope's next page starts; 'end': none left. */
  let cursors = new Map<string, Cursor | 'end' | null>();
  /** When each scope shown was last seen. */
  let seen = new Map<string, number>();
  /** Per-scope timestamp up to which finished server notes were cleared. */
  let cleared = new Map<string, number>();
  const clearedKey = (scope: string) => `\0cleared|${scope}`;
  /** Unread notes of the history not loaded yet. */
  let hiddenUnread = 0;
  /** The seen times when the panel opened (null: closed). */
  let viewSince: Map<string, number> | null = null;
  let server: { owner: string; project: string; notes: readonly Note[] } | null = null;
  /** Jobs made here and still running: updates reach them whatever is shown. */
  const live = new Map<string, Note>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Notes kept out of the history (passing hints). */
  const passing = new Set<string>();
  let beat: ReturnType<typeof setInterval> | null = null;
  let lastAt = 0;
  let announcement: Announcement | null = null;
  /** Said since the last emit: told together (two jobs ending at once are both heard). */
  let toSay: { text: string; level: Level }[] = [];
  let created = 0;
  let reveals = 0;
  let revealed: string | null = null;
  let snapshot: CenterSnapshot = {
    notes: [],
    unread: 0,
    running: 0,
    more: false,
    announcement: null,
    reveals: 0,
    revealed: null,
  };
  const listeners = new Set<() => void>();

  const scopes = (): string[] =>
    owner === null
      ? []
      : project === null
        ? [scopeOf(owner, null)]
        : [scopeOf(owner, project), scopeOf(owner, null)];
  const shown = (n: Pick<Note, 'owner' | 'project'>) =>
    owner !== null && n.owner === owner && (n.project === null || n.project === project);
  const seenOf = (n: Note) => seen.get(scopeOf(n.owner, n.project)) ?? 0;
  const clearedOf = (n: Note) => cleared.get(scopeOf(n.owner, n.project)) ?? 0;

  const emit = () => {
    if (toSay.length > 0) {
      announcement = {
        seq: (announcement?.seq ?? 0) + 1,
        text: toSay.map((x) => x.text).join(' · '),
        level: toSay.some((x) => x.level === 'error') ? 'error' : (toSay.at(-1)?.level ?? 'info'),
      };
      toSay = [];
    }
    const serverNotes =
      server && server.owner === owner && server.project === project
        ? server.notes.filter((n) => n.state === 'running' || n.changedAt > clearedOf(n))
        : [];
    const notes = [...serverNotes, ...local].sort(newestFirst).map((n) => {
      const scope = scopeOf(n.owner, n.project);
      const since = viewSince ? (viewSince.get(scope) ?? 0) : null;
      return { ...n, read: n.changedAt <= seenOf(n), fresh: since !== null && n.changedAt > since };
    });
    snapshot = {
      notes,
      unread: notes.filter((n) => !n.read).length + hiddenUnread,
      running: notes.filter((n) => n.state === 'running').length,
      more: [...cursors.values()].some((c) => c !== 'end'),
      announcement,
      reveals,
      revealed,
    };
    for (const l of listeners) l();
  };

  const write = (note: Note) => {
    const t = timers.get(note.id);
    if (t) clearTimeout(t);
    timers.delete(note.id);
    if (!passing.has(note.id)) void db.put(note).catch(() => {});
  };
  /** Writes a note now (made, ended) or soon (progress). Only this page's notes are written. */
  const persist = (note: Note, immediate = false) => {
    if (passing.has(note.id)) return;
    if (immediate) return write(note);
    if (timers.has(note.id)) return;
    timers.set(
      note.id,
      setTimeout(() => {
        timers.delete(note.id);
        const latest = live.get(note.id);
        if (latest) write(latest);
      }, PERSIST_EVERY_MS),
    );
  };

  /** Running jobs say they are alive, so other pages do not take them for stopped. */
  const heartbeat = () => {
    if (live.size > 0 && !beat) {
      beat = setInterval(() => {
        for (const [id, n] of live) {
          const next = { ...n, beat: now() };
          live.set(id, next);
          write(next);
        }
      }, BEAT_MS);
    } else if (live.size === 0 && beat) {
      clearInterval(beat);
      beat = null;
    }
  };

  const say = (n: Note, open: boolean) => {
    if (!shown(n)) return;
    toSay.push({ text: n.description ? `${n.title}. ${n.description}` : n.title, level: n.level });
    if (open) {
      reveals += 1;
      revealed = n.id;
    }
  };

  const make = (o: NotifyOptions, state?: NoteState): Note | null => {
    const by = o.owner ?? owner;
    if (by === null) return null;
    const at = Math.max(now(), lastAt + 1);
    lastAt = at;
    return {
      id: newId(),
      owner: by,
      title: o.title,
      ...(o.description ? { description: o.description } : {}),
      level: o.level ?? 'info',
      at,
      changedAt: at,
      project: o.project === undefined ? project : o.project,
      ...(state ? { state, progress: null, beat: at } : {}),
      lines: [],
      source: 'local',
    };
  };

  const add = (note: Note) => {
    if (shown(note)) local = [note, ...local];
    if (note.state === 'running') live.set(note.id, note);
    heartbeat();
    persist(note, true);
    // A long session prunes too.
    created += 1;
    if (created % 50 === 0) void db.prune(scopeOf(note.owner, note.project)).catch(() => {});
  };

  /** Running jobs of other pages, shown here: read again, ended or stopped when quiet. */
  let foreignTimer: ReturnType<typeof setInterval> | null = null;
  const watchForeign = () => {
    const foreign = () =>
      local.filter((n) => n.state === 'running' && n.source === 'local' && !live.has(n.id));
    if (foreign().length > 0 && !foreignTimer) {
      foreignTimer = setInterval(() => {
        const mine = generation;
        void Promise.all(foreign().map((n) => db.get(n.id).catch(() => null))).then((rows) => {
          if (mine !== generation) return;
          const byId = new Map(rows.filter((r): r is Note => r !== null).map((r) => [r.id, r]));
          local = local.map((n) => {
            if (n.state !== 'running' || live.has(n.id) || n.source !== 'local') return n;
            const row = byId.get(n.id) ?? n;
            if (row.state === 'running' && now() - (row.beat ?? row.changedAt) > STALE_MS)
              return { ...row, state: 'interrupted', progress: undefined };
            return row;
          });
          if (foreign().length === 0 && foreignTimer) {
            clearInterval(foreignTimer);
            foreignTimer = null;
          }
          emit();
        });
      }, BEAT_MS);
    }
  };

  /** One page more of each scope; a running note quiet for long was stopped. */
  const loadPage = async (mine: number) => {
    const wanted = scopes().filter((s) => cursors.get(s) !== 'end');
    const pages = await Promise.all(
      wanted.map(async (s) => {
        const before = cursors.get(s) ?? null;
        const list = await db
          .list(s, before === 'end' ? null : before, PAGE)
          .catch(() => [] as Note[]);
        return { s, list };
      }),
    );
    if (mine !== generation) return null;
    const fetched: Note[] = [];
    for (const { s, list } of pages) {
      const last = list.at(-1);
      cursors.set(s, list.length < PAGE || !last ? 'end' : [last.at, last.id]);
      for (const n of list) {
        const own = live.get(n.id);
        if (own) fetched.push(own);
        else if (n.state === 'running' && now() - (n.beat ?? n.changedAt) > STALE_MS)
          fetched.push({ ...n, state: 'interrupted', progress: undefined });
        else fetched.push(n);
      }
    }
    const ids = new Set(local.map((n) => n.id));
    const added = fetched.filter((n) => !ids.has(n.id));
    local = [...local, ...added].sort(newestFirst);
    watchForeign();
    return added;
  };

  const center: Center = {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    setScope(nextOwner, nextProject) {
      if (nextOwner === owner && nextProject === project && generation > 0) return;
      // Writes still waiting go first: the history read next must hold them.
      for (const id of [...timers.keys()]) {
        const latest = live.get(id);
        if (latest) write(latest);
      }
      // Another person: nothing said for the previous one stays in the live region.
      if (nextOwner !== owner) {
        announcement = null;
        toSay = [];
      }
      owner = nextOwner;
      project = nextProject;
      generation += 1;
      const mine = generation;
      // This page's running jobs of the new scope show at once; nothing of another owner.
      local = [...live.values()].filter(shown).sort(newestFirst);
      cursors = new Map(scopes().map((s) => [s, null]));
      seen = new Map();
      cleared = new Map();
      hiddenUnread = 0;
      viewSince = viewSince ? new Map() : null;
      revealed = null;
      emit();
      const ss = scopes();
      void (async () => {
        // Kept to HISTORY_MAX each time a scope opens.
        await Promise.all(ss.map((s) => db.prune(s).catch(() => {})));
        const [marks, clearedMarks] = await Promise.all([
          Promise.all(ss.map((s) => db.seen(s).catch(() => 0))),
          Promise.all(ss.map((s) => db.seen(clearedKey(s)).catch(() => 0))),
        ]);
        if (mine !== generation) return;
        seen = new Map(ss.map((s, i) => [s, marks[i] ?? 0]));
        cleared = new Map(ss.map((s, i) => [s, clearedMarks[i] ?? 0]));
        if (viewSince) viewSince = new Map(seen);
        const added = await loadPage(mine);
        if (!added) return;
        const changed = await Promise.all(
          ss.map((s) => db.countChanged(s, seen.get(s) ?? 0).catch(() => 0)),
        );
        if (mine !== generation) return;
        const loadedUnread = local.filter((n) => n.changedAt > seenOf(n)).length;
        hiddenUnread = Math.max(0, changed.reduce((a, b) => a + b, 0) - loadedUnread);
        emit();
      })();
    },
    async loadMore() {
      const mine = generation;
      const added = await loadPage(mine);
      if (!added) return;
      hiddenUnread = Math.max(
        0,
        hiddenUnread - added.filter((n) => n.changedAt > seenOf(n)).length,
      );
      emit();
    },
    notify(o) {
      const note = make(o);
      if (!note) return '';
      if (o.history === false) passing.add(note.id);
      add(note);
      say(note, o.reveal !== false);
      emit();
      return note.id;
    },
    task(o) {
      const first = make(o, 'running');
      const id = first?.id ?? '';
      if (first) {
        add(first);
        say(first, o.reveal !== false);
        emit();
      }
      const set = (patch: Partial<Note>, end?: 'done' | 'failed') => {
        // The latest copy (a heartbeat may have written one); a job ended stays ended.
        const current = live.get(id);
        if (!current) return;
        const next: Note = {
          ...current,
          ...patch,
          ...(end
            ? { state: end, progress: undefined, changedAt: Math.max(now(), current.changedAt + 1) }
            : {}),
        };
        if (end) live.delete(id);
        else live.set(id, next);
        local = local.map((n) => (n.id === id ? next : n));
        heartbeat();
        persist(next, end !== undefined);
        if (end) say(next, true);
        emit();
      };
      return {
        id,
        update: (patch) => set(patch),
        line(key, text, options) {
          const current = live.get(id);
          if (!current) return;
          const line: NoteLine = {
            key,
            text,
            level: options?.level ?? 'info',
            ...(options && 'progress' in options ? { progress: options.progress } : {}),
          };
          const lines = current.lines.some((l) => l.key === key)
            ? current.lines.map((l) => (l.key === key ? line : l))
            : [...current.lines, line];
          set({ lines });
        },
        done: (patch) => set({ ...patch, level: patch?.level ?? 'success' }, 'done'),
        fail: (patch) => set({ ...patch, level: 'error' }, 'failed'),
      };
    },
    markRead() {
      if (snapshot.unread === 0) return;
      const at = Math.max(now(), ...snapshot.notes.map((n) => n.changedAt));
      for (const s of scopes()) {
        seen.set(s, at);
        void db.setSeen(s, at).catch(() => {});
      }
      hiddenUnread = 0;
      emit();
    },
    async clear() {
      // A pending page read must not bring the cleared notes back.
      generation += 1;
      const ss = scopes();
      const at = Math.max(
        now(),
        ...ss.map((s) => cleared.get(s) ?? 0),
        ...snapshot.notes.map((n) => n.changedAt),
      );
      for (const s of ss) cleared.set(s, at);
      local = local.filter((n) => live.has(n.id));
      cursors = new Map(ss.map((s) => [s, 'end']));
      hiddenUnread = 0;
      emit();
      await Promise.all(
        ss.flatMap((s) => [
          db.clear(s).catch(() => {}),
          db.setSeen(clearedKey(s), at).catch(() => {}),
        ]),
      );
      for (const n of live.values()) if (shown(n)) write(n);
    },
    viewing(open) {
      viewSince = open ? new Map(seen) : null;
      emit();
    },
    owner: () => owner,
    project: () => project,
    setServerNotes(p, notes) {
      if (owner === null) return;
      const before = new Map(
        (server && server.owner === owner && server.project === p ? server.notes : []).map((n) => [
          n.id,
          n.state,
        ]),
      );
      server = { owner, project: p, notes };
      // A job seen running here and now ended: said, and the panel opens.
      for (const n of notes) {
        const was = before.get(n.id);
        if (was === 'running' && n.state !== 'running' && n.project === project) say(n, true);
      }
      emit();
    },
  };
  return center;
}

export { HISTORY_MAX };
