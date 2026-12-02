// SPDX-License-Identifier: GPL-3.0-or-later
// The upload manager (legacy `uploader/uploader.js`): datasets waiting to be
// sent, their options, and their sending. Outside React: the Toolbox and a
// local view's "Upload" tool add to it; sending goes on when its window
// closes. A dataset belongs to the user and project it was added in: another
// user's are dropped (and their sending stopped), another project's are kept
// aside, never sent elsewhere. Once the server has a file, the import is a
// server job: its end is in the notification panel (server-jobs.ts).
import { expectUpload, refreshServerJobs } from '@/notifications/server-jobs';

import { addParts, groupFiles, type ItemSource, payloadOf, titleOf } from './items';
import { sendFile, SendFailure, type UploadAnswer, type UploadOptions } from './transport';

export interface ItemOptions {
  createView: boolean;
  enableWms: boolean;
  enableDownload: boolean;
  /** EPSG code of the file's coordinates, when its own is missing or wrong. */
  sourceSrs: number | null;
  /** The view's attribute; null: the server picks one. */
  attribute: string | null;
}

export type ItemState = 'ready' | 'sending' | 'sent' | 'failed';

export interface UploadItem {
  key: string;
  /** Who added it and where (the session and project of that moment). */
  owner: string;
  project: string;
  source: ItemSource;
  title: string;
  options: ItemOptions;
  /** Attribute names, when known before sending (a local view). */
  attributes: readonly string[] | null;
  /** The local view it comes from (no coordinate system to give: WGS 84). */
  localView: string | null;
  state: ItemState;
  sent: number;
  total: number;
  /** The upload made for it: a try again goes on with it rather than a new one. */
  uploadId: string | null;
  /** Why it failed: a code for the messages (`app_up_send_<code>`). */
  error: string | null;
}

export interface ManagerSnapshot {
  open: boolean;
  /** The datasets of the current user and project. */
  items: readonly UploadItem[];
  /** "Upload all" runs. */
  batch: boolean;
}

const DEFAULTS: ItemOptions = {
  createView: true,
  enableWms: false,
  enableDownload: false,
  sourceSrs: null,
  attribute: null,
};

/** Refusals the messages name; others read as `failed`. */
const KNOWN = new Set([
  'too_large',
  'too_many_uploads',
  'storage_full',
  'unsupported_format',
  'sign_in_required',
  'forbidden',
  'not_found',
  'network',
]);

export function errorOf(e: unknown): string {
  if (e instanceof DOMException && e.name === 'AbortError') return 'canceled';
  if (!(e instanceof SendFailure)) return 'failed';
  const r = e.reason;
  if (r.kind === 'network') return 'network';
  if (r.kind === 'aborted') return 'canceled';
  if (r.fields?.filename === 'unsupported_format') return 'unsupported_format';
  return KNOWN.has(r.code) ? r.code : 'failed';
}

export interface Manager {
  subscribe(listener: () => void): () => void;
  getSnapshot(): ManagerSnapshot;
  /** The signed-in user (`u<id>`, `anon`) and the open project. */
  setScope(owner: string, project: string | null): void;
  setOpen(open: boolean): void;
  addFiles(files: readonly File[]): void;
  /** A local view's data (its stored GeoJSON Blob), as a file (its "Upload" tool). */
  /** The user and project datasets are added to now (a local view read before it is added keeps the one of its click). */
  scope(): { owner: string; project: string | null };
  addLocal(
    view: { id: string; title: string; blob: Blob; attributes: readonly string[] },
    scope?: { owner: string; project: string | null },
  ): void;
  /** Files dropped on a dataset: its missing parts join it, the rest are new datasets. */
  addParts(key: string, files: readonly File[]): void;
  update(
    key: string,
    patch: Partial<Pick<UploadItem, 'title'>> & { options?: Partial<ItemOptions> },
  ): void;
  remove(key: string): void;
  /** Removes what is not being sent. */
  reset(): void;
  /** Sends one dataset; with `leave`, it leaves the list once the server has it ("Upload all"). */
  send(key: string, language: string, leave?: boolean): Promise<void>;
  sendAll(language: string): Promise<void>;
  cancel(key: string): void;
}

export const canSend = (i: UploadItem): boolean =>
  (i.state === 'ready' || i.state === 'failed') &&
  i.source.issues.length === 0 &&
  i.title.trim() !== '';

/** The upload's state on the server (a try again: resume, done already, or a new one). */
export type UploadStatus = (project: string, id: string) => Promise<UploadAnswer | null>;

const fetchStatus: UploadStatus = async (project, id) => {
  try {
    const r = await fetch(
      `/api/projects/${encodeURIComponent(project)}/uploads/${encodeURIComponent(id)}`,
      { credentials: 'same-origin' },
    );
    return r.ok ? ((await r.json()) as UploadAnswer) : null;
  } catch {
    return null;
  }
};

export function createManager(
  send: typeof sendFile = sendFile,
  onStarted: (id: string | null) => void = (id) => {
    if (id) expectUpload(id);
    refreshServerJobs();
  },
  status: UploadStatus = fetchStatus,
): Manager {
  let open = false;
  let owner = 'anon';
  let project: string | null = null;
  let all: UploadItem[] = [];
  let batch = false;
  let counter = 0;
  const aborts = new Map<string, AbortController>();
  let snapshot: ManagerSnapshot = { open, items: [], batch };
  const listeners = new Set<() => void>();
  const mine = (i: UploadItem) => i.owner === owner && i.project === project;
  const emit = () => {
    snapshot = { open, items: all.filter(mine), batch };
    for (const l of listeners) l();
  };
  const patch = (key: string, p: Partial<UploadItem>) => {
    all = all.map((i) => (i.key === key ? { ...i, ...p } : i));
    emit();
  };
  const make = (source: ItemSource, extra: Partial<UploadItem> = {}): UploadItem | null => {
    if (!project) return null;
    counter += 1;
    return {
      key: `up-${counter}`,
      owner,
      project,
      source,
      title: titleOf(source.filename),
      options: { ...DEFAULTS, createView: source.spatial },
      attributes: null,
      localView: null,
      state: 'ready',
      sent: 0,
      total: source.files.reduce((n, f) => n + f.size, 0),
      uploadId: null,
      error: null,
      ...extra,
    };
  };
  /** Shapefile parts go to their own incomplete card when there is one; the rest are new datasets. */
  const place = (files: readonly File[]) => {
    let rest = [...files];
    for (const item of all.filter(
      (i) =>
        mine(i) && i.state !== 'sending' && i.source.issues.some((x) => x.code === 'missing_part'),
    )) {
      const r = addParts(item.source, rest);
      if (r.item !== item.source)
        patch(item.key, { source: r.item, total: r.item.files.reduce((n, f) => n + f.size, 0) });
      rest = r.rest;
    }
    const made = groupFiles(rest)
      .map((s) => make(s))
      .filter((i): i is UploadItem => i !== null);
    all = [...all, ...made];
  };
  const manager: Manager = {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    setScope(nextOwner, nextProject) {
      if (nextOwner !== owner) {
        // Another person in this tab: nothing of the previous one is kept, nor sent with the new session.
        for (const i of all) aborts.get(i.key)?.abort();
        all = [];
        batch = false;
      }
      owner = nextOwner;
      project = nextProject;
      emit();
    },
    setOpen(next) {
      open = next;
      emit();
    },
    addFiles(files) {
      place(files);
      open = true;
      emit();
    },
    scope: () => ({ owner, project }),
    addLocal(view, at) {
      // Another user or project since the click: not added there.
      if (at && (at.owner !== owner || at.project !== project)) return;
      // Once: the same view twice is the same dataset.
      const existing = all.find((i) => mine(i) && i.localView === view.id && i.state !== 'sent');
      if (!existing) {
        const file = new File([view.blob], `${view.title}.geojson`, {
          type: 'application/geo+json',
        });
        const item = make(
          { files: [file], filename: file.name, spatial: true, hosted: false, issues: [] },
          { title: view.title, attributes: view.attributes, localView: view.id },
        );
        if (item) all = [...all, item];
      }
      open = true;
      emit();
    },
    addParts(key, files) {
      const item = all.find((i) => i.key === key);
      if (!item || item.state === 'sending') return;
      const r = addParts(item.source, files);
      if (r.item !== item.source)
        patch(key, { source: r.item, total: r.item.files.reduce((n, f) => n + f.size, 0) });
      if (r.rest.length > 0) {
        place(r.rest);
        emit();
      }
    },
    update(key, p) {
      const item = all.find((i) => i.key === key);
      if (!item || item.state === 'sending') return;
      patch(key, {
        ...(p.title !== undefined ? { title: p.title } : {}),
        ...(p.options ? { options: { ...item.options, ...p.options } } : {}),
      });
    },
    remove(key) {
      aborts.get(key)?.abort();
      all = all.filter((i) => i.key !== key);
      emit();
    },
    reset() {
      all = all.filter((i) => !mine(i) || i.state === 'sending');
      emit();
    },
    async send(key, language, leave = false) {
      const item = all.find((i) => i.key === key);
      if (!item || !canSend(item) || !mine(item)) return;
      const abort = new AbortController();
      aborts.set(key, abort);
      patch(key, { state: 'sending', sent: 0, error: null });
      const o = item.options;
      const attribute = o.attribute?.trim();
      const options: UploadOptions = {
        title: item.title.trim(),
        language,
        enableDownload: o.enableDownload,
        enableWms: o.enableWms,
        createView: item.source.spatial && o.createView,
        ...(o.sourceSrs !== null && !item.localView ? { sourceSrs: o.sourceSrs } : {}),
        ...(o.createView && attribute ? { attribute } : {}),
      };
      const done = (size: number) => {
        if (leave) {
          all = all.filter((i) => i.key !== key);
          emit();
        } else patch(key, { state: 'sent', sent: size, error: null });
      };
      try {
        // Tried before: the server may have it all already, or part of it.
        let resume: string | undefined;
        if (item.uploadId) {
          const before = await status(item.project, item.uploadId);
          if (before && ['queued', 'importing', 'done'].includes(before.state)) {
            done(item.total);
            onStarted(item.uploadId);
            return;
          }
          if (before?.state === 'receiving') resume = item.uploadId;
        }
        const body = await payloadOf(item.source, abort.signal);
        await send(item.project, body, item.source.filename, options, {
          signal: abort.signal,
          ...(resume ? { resume } : {}),
          onCreated: (id) => {
            patch(key, { uploadId: id });
            onStarted(id);
          },
          onProgress: (sent, total) => patch(key, { sent, total }),
        });
        done(body.size);
        // The import runs on the server: its job, read now (the panel shows its end).
        onStarted(all.find((i) => i.key === key)?.uploadId ?? item.uploadId);
      } catch (e) {
        if (!all.some((i) => i.key === key)) return;
        const error = errorOf(e);
        // A canceled upload is gone on the server: a new one next time.
        patch(key, { state: 'failed', error, ...(error === 'canceled' ? { uploadId: null } : {}) });
      } finally {
        aborts.delete(key);
      }
    },
    async sendAll(language) {
      // One batch at a time, each dataset tried once: one after another (the server takes few at once).
      if (batch) return;
      batch = true;
      emit();
      const tried = new Set<string>();
      try {
        for (;;) {
          const next = all.find((i) => mine(i) && canSend(i) && !tried.has(i.key));
          if (!next || !batch) break;
          tried.add(next.key);
          await manager.send(next.key, language, true);
        }
      } finally {
        batch = false;
        emit();
      }
    },
    cancel(key) {
      aborts.get(key)?.abort();
    },
  };
  return manager;
}

/** The app's upload manager. */
export const uploadManager = createManager();
