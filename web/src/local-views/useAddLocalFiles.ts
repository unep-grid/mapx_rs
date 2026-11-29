// SPDX-License-Identifier: GPL-3.0-or-later
// Adding files to the map as local views (docs/views.md, "Local views"): by a
// drop on the map or the Toolbox. Each file becomes a view of the open
// project, kept in this browser, switched on; the map moves to the first.
import { useCallback, useContext } from 'react';

import { useI18n } from '@/i18n/context';
import { toast } from '@/lib/toast';
import { useMap } from '@/map/context';
import { zoomToExtent } from '@/views/tools';
import { ViewsContext } from '@/views/store';

import { formatOf, maxBytesOf, parseLocalFile, type Parsed } from './parse';
import type { LocalError } from './types';

/** Time to read one file in the worker (a damaged archive must not hang a batch). */
export const PARSE_DEADLINE_MS = 120_000;

/** Reads a file: GeoJSON and zipped shapefiles in a worker (XML needs the page's DOM parser). */
export function parseInBackground(file: File, deadline = PARSE_DEADLINE_MS): Promise<Parsed> {
  const format = formatOf(file.name);
  if (typeof Worker === 'undefined' || format === 'kml' || format === 'gpx' || format === null) return parseLocalFile(file);
  return new Promise((resolve) => {
    const worker = new Worker(new URL('./parse.worker.ts', import.meta.url), { type: 'module' });
    const timer = setTimeout(() => end({ ok: false, error: 'timeout' }), deadline);
    function end(r: Parsed) {
      clearTimeout(timer);
      worker.terminate();
      resolve(r);
    }
    worker.onmessage = (e: MessageEvent<Parsed>) => end(e.data);
    worker.onerror = () => end({ ok: false, error: 'invalid_file' });
    worker.postMessage(file);
  });
}

/** A size in MB, as the messages say it. */
const megabytes = (bytes: number): string => `${Math.round(bytes / (1024 * 1024))} MB`;

/** Adds files as local views; returns how many were added. */
export function useAddLocalFiles(read: (file: File) => Promise<Parsed> = parseInBackground): (files: Iterable<File>) => Promise<number> {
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
        toast({ title: t('app_local_needs_project'), variant: 'destructive' });
        return 0;
      }
      const message = (file: File, error: LocalError) =>
        t(`app_local_error_${error}`, { file: file.name, max: megabytes(maxBytesOf(formatOf(file.name) ?? 'geojson')) });
      const added: { title: string; kept: boolean }[] = [];
      const failed: string[] = [];
      for (const file of list) {
        const parsed = await read(file);
        if (!parsed.ok) {
          failed.push(message(file, parsed.error));
          continue;
        }
        const r = await local.add(project, file.name, parsed.data);
        if (!r) continue;
        active.set(r.view.id, true);
        if (added.length === 0 && map) zoomToExtent(map, parsed.data.extent);
        added.push({ title: r.view.title.en ?? file.name, kept: r.kept });
      }
      // One message per batch side: a large drop does not push errors out of the queue.
      const [one] = added;
      if (added.length === 1 && one) toast({ title: t(one.kept ? 'app_local_added' : 'app_local_added_session', { title: one.title }) });
      else if (added.length > 1) {
        const session = added.filter((a) => !a.kept);
        toast({
          title: t('app_local_added_many', { count: added.length }),
          description: session.map((a) => t('app_local_added_session', { title: a.title })).join('\n') || undefined,
        });
      }
      if (failed.length === 1) toast({ title: failed[0] ?? '', variant: 'destructive' });
      else if (failed.length > 1) toast({ title: t('app_local_errors', { count: failed.length }), description: failed.join('\n'), variant: 'destructive' });
      return added.length;
    },
    [project, local, active, map, t, read],
  );
}
