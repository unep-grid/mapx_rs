// SPDX-License-Identifier: GPL-3.0-or-later
// Server jobs in the notification center: the caller's uploads in the open
// project (docs/uploads.md), read from the API (publishers and admins only),
// again every two seconds while one is receiving, queued or importing, and
// when `refreshServerJobs()` says one started. Never stored in this browser:
// the server rows are the history.
import type { useI18n } from '@/i18n/context';

import type { Center } from './center';
import type { Note } from './types';

/** An upload as the API answers it (the fields read here). */
export interface UploadRow {
  id: string;
  filename: string;
  size: number;
  offset: number;
  state: 'receiving' | 'queued' | 'importing' | 'done' | 'failed' | 'canceled';
  progress: number;
  createdAt: string;
  /** Last change of the row (unread when later than the panel was seen). */
  updatedAt?: string;
  error?: { code?: string; detail?: string } | null;
  messages?: { level?: string; code?: string; count?: number; names?: string[]; name?: string }[];
}

type T = ReturnType<typeof useI18n>['t'];

const ACTIVE = new Set(['receiving', 'queued', 'importing']);
export const POLL_MS = 2000;

const ERRORS = new Set([
  'not_pmtiles',
  'invalid_pmtiles',
  'unsupported_tile_type',
  'storage',
  'not_raster',
  'not_georeferenced',
  'too_many_bands',
  'unsupported_raster',
  'no_layer',
  'no_crs',
  'no_rows',
  'too_many_features',
  'too_large',
  'no_attribute',
  'no_geometry',
  'conversion',
  'timeout',
  'interrupted',
]);

/** The note of an upload. */
export function uploadNote(u: UploadRow, project: string, owner: string, t: T): Note {
  const parsed = Date.parse(u.createdAt);
  const at = Number.isFinite(parsed) ? parsed : 0;
  const updated = u.updatedAt ? Date.parse(u.updatedAt) : NaN;
  const base = {
    id: `upload:${u.id}`,
    owner,
    title: u.filename,
    at,
    // Progress updates the row too: only an end makes the job news again.
    changedAt: ACTIVE.has(u.state) ? at : Number.isFinite(updated) ? updated : at,
    project,
    lines: [],
    source: 'server' as const,
  };
  switch (u.state) {
    case 'receiving':
      return {
        ...base,
        level: 'info',
        state: 'running',
        progress: u.size > 0 ? (100 * u.offset) / u.size : null,
        description: t('app_upload_receiving'),
      };
    case 'queued':
      return {
        ...base,
        level: 'info',
        state: 'running',
        progress: null,
        description: t('app_upload_queued'),
      };
    case 'importing':
      return {
        ...base,
        level: 'info',
        state: 'running',
        progress: u.progress,
        description: t('app_upload_importing'),
      };
    case 'done': {
      const warnings = (u.messages ?? [])
        .filter((m) => m.level === 'warning')
        .map((m) =>
          m.code === 'invalid_geometries'
            ? t('app_upload_warning_invalid_geometries', { count: m.count ?? 0 })
            : m.code === 'layers_ignored'
              ? t('app_upload_warning_layers_ignored', { names: (m.names ?? []).join(', ') })
              : m.code === 'attribute_missing'
                ? t('app_upload_warning_attribute_missing', { name: m.name ?? '' })
                : '',
        );
      const text = [t('app_upload_done'), ...warnings.filter(Boolean)].join('\n');
      return {
        ...base,
        level: warnings.some(Boolean) ? 'warning' : 'success',
        state: 'done',
        description: text,
      };
    }
    case 'failed': {
      const code = u.error?.code ?? '';
      const reason = ERRORS.has(code)
        ? t(`app_upload_error_${code}` as Parameters<T>[0])
        : t('app_upload_error_other');
      return {
        ...base,
        level: 'error',
        state: 'failed',
        description: u.error?.detail ? `${reason}\n${u.error.detail}` : reason,
      };
    }
    default:
      return { ...base, level: 'info', description: t('app_upload_canceled') };
  }
}

const listeners = new Set<() => void>();
const doneListeners = new Set<(project: string) => void>();
/** Uploads this page started: their end reloads the views list, however fast it came. */
const expected = new Set<string>();
/** An upload started here: its end reloads the views list. */
export function expectUpload(id: string): void {
  expected.add(id);
}
/** An upload of `project` ended well (its source and view exist): the views list reloads. */
export function onUploadDone(listener: (project: string) => void): () => void {
  doneListeners.add(listener);
  return () => doneListeners.delete(listener);
}
/** An upload started or changed here: read the jobs again. */
export function refreshServerJobs(): void {
  for (const l of listeners) l();
}

/** Retry delay after a failed read while jobs ran (doubles, up to a minute). */
const RETRY_MS = [2000, 5000, 15_000, 60_000];

/**
 * Keeps the server jobs of `project` in `center` for `owner` (publisher or
 * more); returns the stop function. A refusal (401, 403: signed out, role
 * taken away) clears them and stops; another failure tries again while jobs
 * ran.
 */
export function watchServerJobs(
  center: Center,
  project: string,
  owner: string,
  t: T,
  fetchFn: typeof fetch = (...a) => fetch(...a),
): () => void {
  let failures = 0;
  let wasActive = false;
  let first = true;
  let running = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let abort: AbortController | null = null;
  const read = async () => {
    if (timer) clearTimeout(timer);
    timer = null;
    abort?.abort();
    abort = new AbortController();
    let rows: UploadRow[];
    const retry = () => {
      if (stopped || (!wasActive && !first)) return;
      timer = setTimeout(() => void read(), RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]);
      failures += 1;
    };
    try {
      const res = await fetchFn(`/api/projects/${encodeURIComponent(project)}/uploads`, {
        credentials: 'same-origin',
        signal: abort.signal,
      });
      if (res.status === 401 || res.status === 403 || res.status === 404) {
        if (!stopped) center.setServerNotes(project, []);
        return;
      }
      if (!res.ok) return retry();
      const body = (await res.json()) as { uploads?: unknown; userId?: unknown } | null;
      // The cookie is the browser's: another tab may have signed someone else in. Not theirs to show here.
      if (!body || `u${String(body.userId)}` !== owner) {
        if (!stopped) center.setServerNotes(project, []);
        return;
      }
      rows = Array.isArray(body.uploads) ? (body.uploads as UploadRow[]) : [];
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      return retry();
    }
    if (stopped) return;
    failures = 0;
    // Ended since the last read: what it made is in the project now.
    const ended = rows.filter(
      (u) => u.state === 'done' && (running.has(u.id) || expected.has(u.id)),
    );
    for (const u of rows) if (!ACTIVE.has(u.state)) expected.delete(u.id);
    if (ended.length > 0) for (const l of doneListeners) l(project);
    running = new Set(rows.filter((u) => ACTIVE.has(u.state)).map((u) => u.id));
    first = false;
    center.setServerNotes(
      project,
      rows.map((u) => uploadNote(u, project, owner, t)),
    );
    // Read again only while a job runs (no polling otherwise).
    wasActive = rows.some((u) => ACTIVE.has(u.state));
    if (wasActive) timer = setTimeout(() => void read(), POLL_MS);
  };
  const again = () => void read();
  listeners.add(again);
  void read();
  return () => {
    stopped = true;
    listeners.delete(again);
    abort?.abort();
    if (timer) clearTimeout(timer);
    center.setServerNotes(project, []);
  };
}
