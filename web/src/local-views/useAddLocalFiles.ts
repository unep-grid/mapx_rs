// SPDX-License-Identifier: GPL-3.0-or-later
// Adding files to the map as local views (docs/views.md, "Local views"): by a
// drop on the map or the Toolbox. Each file becomes a view of the open
// project, kept in this browser, switched on; the map moves to the first.
// A drop is one job in the notification center (legacy progress screen):
// per file, reading (a percentage), checking, saving, and its end.
import { useCallback, useContext } from 'react';

import { useI18n } from '@/i18n/context';
import { useMap } from '@/map/context';
import { notify, task as startTask } from '@/notifications';
import type { TaskHandle } from '@/notifications';
import { zoomToExtent } from '@/views/tools';
import { ViewsContext } from '@/views/store';

import { formatOf, maxBytesOf, pack, parseLocalBytes, refusalOf, type Packed } from './parse';
import type { LocalError } from './types';

/** Time to check one file in the worker (a damaged archive must not hang a batch). */
export const PARSE_DEADLINE_MS = 120_000;

/** Reads a file with its progress (0–100). */
export function readWithProgress(
  file: Blob,
  onProgress: (percent: number) => void,
): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress((100 * e.loaded) / e.total);
    };
    reader.onload = () =>
      reader.result instanceof ArrayBuffer ? resolve(reader.result) : reject(new Error('read'));
    reader.onerror = () => reject(reader.error ?? new Error('read'));
    reader.readAsArrayBuffer(file);
  });
}

/** Checks the bytes of a file: GeoJSON and zipped shapefiles in a worker (XML needs the page's DOM parser). */
export async function parseInBackground(
  name: string,
  bytes: ArrayBuffer,
  deadline = PARSE_DEADLINE_MS,
): Promise<Packed> {
  const format = formatOf(name);
  // KML and GPX: on the page (small, 20 MB at most).
  if (typeof Worker === 'undefined' || format === 'kml' || format === 'gpx' || format === null)
    return pack(await parseLocalBytes(name, bytes));
  return new Promise((resolve) => {
    const worker = new Worker(new URL('./parse.worker.ts', import.meta.url), { type: 'module' });
    const timer = setTimeout(() => end({ ok: false, error: 'timeout' }), deadline);
    function end(r: Packed) {
      clearTimeout(timer);
      worker.terminate();
      resolve(r);
    }
    worker.onmessage = (e: MessageEvent<Packed>) => end(e.data);
    worker.onerror = () => end({ ok: false, error: 'invalid_file' });
    // Handed over, not copied.
    worker.postMessage({ name, bytes }, [bytes]);
  });
}

/** A size in MB, as the messages say it. */
const megabytes = (bytes: number): string => `${Math.round(bytes / (1024 * 1024))} MB`;

export interface AddLocalFilesOptions {
  read?: typeof readWithProgress;
  parse?: (name: string, bytes: ArrayBuffer) => Promise<Packed>;
}

/** Adds files as local views; returns how many were added. */
export function useAddLocalFiles({
  read = readWithProgress,
  parse = parseInBackground,
}: AddLocalFilesOptions = {}): (files: Iterable<File>) => Promise<number> {
  // Outside the views (a Toolbox rendered alone): nothing to add to.
  const views = useContext(ViewsContext);
  const project = views?.project ?? null;
  const local = views?.local;
  const active = views?.active;
  const map = useMap();
  const { t } = useI18n();
  return useCallback(
    async (files) => {
      const list = [...files];
      if (list.length === 0 || !local || !active) return 0;
      if (!project) {
        notify({ title: t('app_local_needs_project'), level: 'error' });
        return 0;
      }
      const message = (file: File, error: LocalError) =>
        t(`app_local_error_${error}`, {
          file: file.name,
          max: megabytes(maxBytesOf(formatOf(file.name) ?? 'geojson')),
        });
      const first = list[0];
      const job: TaskHandle = startTask({
        title:
          list.length === 1 && first
            ? t('app_local_batch_one', { file: first.name })
            : t('app_local_batch', { count: list.length }),
        project,
      });
      const added: { title: string; kept: boolean }[] = [];
      const failed: string[] = [];
      for (const [i, file] of list.entries()) {
        const key = String(i);
        const step = (fraction: number) =>
          job.update({ progress: (100 * (i + fraction)) / list.length });
        const refuse = (error: LocalError) => {
          const text = message(file, error);
          failed.push(text);
          job.line(key, text, { level: 'error' });
        };
        const refused = refusalOf(file);
        if (refused) {
          refuse(refused);
          continue;
        }
        let bytes: ArrayBuffer;
        try {
          job.line(key, t('app_local_reading', { file: file.name }), { progress: 0 });
          bytes = await read(file, (p) => {
            job.line(key, t('app_local_reading', { file: file.name }), { progress: p });
            step((0.5 * p) / 100);
          });
        } catch {
          refuse('invalid_file');
          continue;
        }
        job.line(key, t('app_local_checking', { file: file.name }), { progress: null });
        // A worker the browser refuses to start reads as a broken file: the batch goes on.
        const parsed = await parse(file.name, bytes).catch((): Packed => ({
          ok: false,
          error: 'invalid_file',
        }));
        if (!parsed.ok) {
          refuse(parsed.error);
          continue;
        }
        job.line(key, t('app_local_saving', { file: file.name }), { progress: null });
        step(0.75);
        const r = await local.add(project, file.name, parsed.data);
        if (!r) {
          refuse('project_changed');
          continue;
        }
        active.set(r.view.id, true);
        if (added.length === 0 && map) zoomToExtent(map, parsed.data.extent);
        added.push({ title: r.view.title.en ?? file.name, kept: r.kept });
        job.line(key, t('app_local_line_done', { file: file.name, count: parsed.data.count }), {
          level: r.kept ? 'success' : 'warning',
        });
      }
      const session = added
        .filter((a) => !a.kept)
        .map((a) => t('app_local_added_session', { title: a.title }));
      const [one] = added;
      const title =
        added.length === 1 && one
          ? t(one.kept ? 'app_local_added' : 'app_local_added_session', { title: one.title })
          : added.length > 1
            ? t('app_local_added_many', { count: added.length })
            : failed.length === 1
              ? (failed[0] ?? '')
              : t('app_local_errors', { count: failed.length });
      // Added files: the refused ones said below the title (each with its reason).
      const description = [
        ...(added.length > 1 ? session : []),
        ...(added.length > 0 ? failed : []),
      ].join('\n');
      if (added.length === 0)
        job.fail({ title, ...(failed.length > 1 ? { description: failed.join('\n') } : {}) });
      else
        job.done({
          title,
          ...(description ? { description } : {}),
          level: failed.length > 0 || session.length > 0 ? 'warning' : 'success',
        });
      return added.length;
    },
    [project, local, active, map, t, read, parse],
  );
}
