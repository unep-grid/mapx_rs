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
  error?: { code?: string; detail?: string } | null;
  messages?: { level?: string; code?: string; count?: number; names?: string[] }[];
}

type T = ReturnType<typeof useI18n>['t'];

const ACTIVE = new Set(['receiving', 'queued', 'importing']);
export const POLL_MS = 2000;

const ERRORS = new Set([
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
export function uploadNote(u: UploadRow, project: string, t: T): Note {
  const at = Date.parse(u.createdAt);
  const base = { id: `upload:${u.id}`, title: u.filename, at: Number.isFinite(at) ? at : 0, project, lines: [], read: false, source: 'server' as const };
  switch (u.state) {
    case 'receiving':
      return { ...base, level: 'info', state: 'running', progress: u.size > 0 ? (100 * u.offset) / u.size : null, description: t('app_upload_receiving') };
    case 'queued':
      return { ...base, level: 'info', state: 'running', progress: null, description: t('app_upload_queued') };
    case 'importing':
      return { ...base, level: 'info', state: 'running', progress: u.progress, description: t('app_upload_importing') };
    case 'done': {
      const warnings = (u.messages ?? []).filter((m) => m.level === 'warning').map((m) =>
        m.code === 'invalid_geometries'
          ? t('app_upload_warning_invalid_geometries', { count: m.count ?? 0 })
          : m.code === 'layers_ignored'
            ? t('app_upload_warning_layers_ignored', { names: (m.names ?? []).join(', ') })
            : '',
      );
      const text = [t('app_upload_done'), ...warnings.filter(Boolean)].join('\n');
      return { ...base, level: warnings.some(Boolean) ? 'warning' : 'success', state: 'done', description: text };
    }
    case 'failed': {
      const code = u.error?.code ?? '';
      const reason = ERRORS.has(code) ? t(`app_upload_error_${code}` as Parameters<T>[0]) : t('app_upload_error_other');
      return { ...base, level: 'error', state: 'failed', description: u.error?.detail ? `${reason}\n${u.error.detail}` : reason };
    }
    default:
      return { ...base, level: 'info', description: t('app_upload_canceled') };
  }
}

const listeners = new Set<() => void>();
/** An upload started or changed here: read the jobs again. */
export function refreshServerJobs(): void {
  for (const l of listeners) l();
}

/**
 * Keeps the server jobs of `project` in `center` while `allowed` (publisher
 * or more); returns the stop function.
 */
export function watchServerJobs(
  center: Center,
  project: string,
  t: T,
  fetchFn: typeof fetch = (...a) => fetch(...a),
): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;
  let abort: AbortController | null = null;
  const read = async () => {
    if (timer) clearTimeout(timer);
    timer = null;
    abort?.abort();
    abort = new AbortController();
    let rows: UploadRow[];
    try {
      const res = await fetchFn(`/api/projects/${encodeURIComponent(project)}/uploads`, { credentials: 'same-origin', signal: abort.signal });
      if (!res.ok) return;
      const body: unknown = await res.json();
      rows = typeof body === 'object' && body !== null && Array.isArray((body as { uploads?: unknown }).uploads) ? (body as { uploads: UploadRow[] }).uploads : [];
    } catch {
      return;
    }
    if (stopped) return;
    center.setServerNotes(project, rows.map((u) => uploadNote(u, project, t)));
    // Read again only while a job runs (no polling otherwise).
    if (rows.some((u) => ACTIVE.has(u.state))) timer = setTimeout(() => void read(), POLL_MS);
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
