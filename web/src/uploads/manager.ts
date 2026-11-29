// SPDX-License-Identifier: GPL-3.0-or-later
// The upload manager (legacy `uploader/uploader.js`): datasets waiting to be
// sent, their options, and their sending. Outside React: the Toolbox and a
// local view's "Upload" tool add to it; sending goes on when its window
// closes. Once the server has a file, the import is a server job: its end is
// in the notification panel (server-jobs.ts).
import { refreshServerJobs } from '@/notifications/server-jobs';

import { groupFiles, type ItemSource, payloadOf, titleOf, addParts } from './items';
import { sendFile, SendFailure, type UploadOptions } from './transport';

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
  /** Why it failed: a code for the messages (`app_upload_send_<code>`). */
  error: string | null;
}

export interface ManagerSnapshot {
  open: boolean;
  items: readonly UploadItem[];
}

const DEFAULTS: ItemOptions = { createView: true, enableWms: false, enableDownload: false, sourceSrs: null, attribute: null };

/** Refusals the messages name; others read as `failed`. */
const KNOWN = new Set(['too_large', 'too_many_uploads', 'storage_full', 'unsupported_format', 'sign_in_required', 'forbidden', 'not_found', 'network']);

export function errorOf(e: unknown): string {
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
  setOpen(open: boolean): void;
  addFiles(files: readonly File[]): void;
  /** A local view's data, as a GeoJSON file (its "Upload" tool). */
  addLocal(view: { id: string; title: string; geojson: unknown; attributes: readonly string[] }): void;
  /** Missing parts dropped on a dataset. */
  addParts(key: string, files: readonly File[]): void;
  update(key: string, patch: Partial<Pick<UploadItem, 'title'>> & { options?: Partial<ItemOptions> }): void;
  remove(key: string): void;
  /** Removes what is not being sent. */
  reset(): void;
  /** Sends one dataset; with `leave`, it leaves the list once the server has it ("Upload all"). */
  send(key: string, project: string, language: string, leave?: boolean): Promise<void>;
  sendAll(project: string, language: string): Promise<void>;
  cancel(key: string): void;
}

export const canSend = (i: UploadItem): boolean => (i.state === 'ready' || i.state === 'failed') && i.source.issues.length === 0 && i.title.trim() !== '';

export function createManager(send: typeof sendFile = sendFile, onStarted: () => void = refreshServerJobs): Manager {
  let open = false;
  let items: UploadItem[] = [];
  let counter = 0;
  const aborts = new Map<string, AbortController>();
  let snapshot: ManagerSnapshot = { open, items };
  const listeners = new Set<() => void>();
  const emit = () => {
    snapshot = { open, items };
    for (const l of listeners) l();
  };
  const patch = (key: string, p: Partial<UploadItem>) => {
    items = items.map((i) => (i.key === key ? { ...i, ...p } : i));
    emit();
  };
  const make = (source: ItemSource, extra: Partial<UploadItem> = {}): UploadItem => {
    counter += 1;
    const total = source.files.reduce((n, f) => n + f.size, 0);
    return {
      key: `up-${counter}`,
      source,
      title: titleOf(source.filename),
      options: { ...DEFAULTS, createView: source.spatial },
      attributes: null,
      localView: null,
      state: 'ready',
      sent: 0,
      total,
      error: null,
      ...extra,
    };
  };
  const manager: Manager = {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getSnapshot: () => snapshot,
    setOpen(next) {
      open = next;
      emit();
    },
    addFiles(files) {
      items = [...items, ...groupFiles(files).map((s) => make(s))];
      open = true;
      emit();
    },
    addLocal(view) {
      // Once: the same view twice is the same dataset.
      const existing = items.find((i) => i.localView === view.id && i.state !== 'sent');
      if (!existing) {
        const file = new File([JSON.stringify(view.geojson)], `${view.title}.geojson`, { type: 'application/geo+json' });
        items = [...items, make({ files: [file], filename: file.name, spatial: true, issues: [] }, { title: view.title, attributes: view.attributes, localView: view.id })];
      }
      open = true;
      emit();
    },
    addParts(key, files) {
      const item = items.find((i) => i.key === key);
      if (!item || item.state === 'sending') return;
      const source = addParts(item.source, files);
      patch(key, { source, total: source.files.reduce((n, f) => n + f.size, 0) });
    },
    update(key, p) {
      const item = items.find((i) => i.key === key);
      if (!item || item.state === 'sending') return;
      patch(key, { ...(p.title !== undefined ? { title: p.title } : {}), ...(p.options ? { options: { ...item.options, ...p.options } } : {}) });
    },
    remove(key) {
      aborts.get(key)?.abort();
      items = items.filter((i) => i.key !== key);
      emit();
    },
    reset() {
      items = items.filter((i) => i.state === 'sending');
      emit();
    },
    async send(key, project, language, leave = false) {
      const item = items.find((i) => i.key === key);
      if (!item || !canSend(item)) return;
      const abort = new AbortController();
      aborts.set(key, abort);
      patch(key, { state: 'sending', sent: 0, error: null });
      const o = item.options;
      const options: UploadOptions = {
        title: item.title.trim(),
        language,
        enableDownload: o.enableDownload,
        enableWms: o.enableWms,
        createView: item.source.spatial && o.createView,
        ...(o.sourceSrs !== null && !item.localView ? { sourceSrs: o.sourceSrs } : {}),
        ...(o.createView && o.attribute ? { attribute: o.attribute } : {}),
      };
      try {
        const body = await payloadOf(item.source);
        await send(project, body, item.source.filename, options, {
          signal: abort.signal,
          onCreated: () => onStarted(),
          onProgress: (sent, total) => patch(key, { sent, total }),
        });
        // Handed over: the rest is a server job in the notification panel.
        if (leave) {
          items = items.filter((i) => i.key !== key);
          emit();
        } else patch(key, { state: 'sent', sent: body.size });
        // The import runs on the server: its job, read now (the panel shows its end).
        onStarted();
      } catch (e) {
        if (!items.some((i) => i.key === key)) return;
        patch(key, { state: 'failed', error: errorOf(e) });
      } finally {
        aborts.delete(key);
      }
    },
    async sendAll(project, language) {
      // One after another: the server takes few at once, and the network one file at full speed.
      // Each leaves the list once sent (layers and tables alike); a failed one stays, to try again.
      for (const item of items.filter(canSend)) await manager.send(item.key, project, language, true);
    },
    cancel(key) {
      aborts.get(key)?.abort();
    },
  };
  return manager;
}

/** The app's upload manager. */
export const uploadManager = createManager();
