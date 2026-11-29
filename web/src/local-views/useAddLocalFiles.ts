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

import { formatOf, parseLocalFile, type Parsed } from './parse';

/** Reads a file: GeoJSON and zipped shapefiles in a worker (XML needs the page's DOM parser). */
export function parseInBackground(file: File): Promise<Parsed> {
  const format = formatOf(file.name);
  if (typeof Worker === 'undefined' || format === 'kml' || format === 'gpx' || format === null) return parseLocalFile(file);
  return new Promise((resolve) => {
    const worker = new Worker(new URL('./parse.worker.ts', import.meta.url), { type: 'module' });
    const end = (r: Parsed) => {
      worker.terminate();
      resolve(r);
    };
    worker.onmessage = (e: MessageEvent<Parsed>) => end(e.data);
    worker.onerror = () => end({ ok: false, error: 'invalid_file' });
    worker.postMessage(file);
  });
}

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
      if (list.length === 0) return 0;
      if (!local || !active) return 0;
      if (!project) {
        toast({ title: t('app_local_needs_project'), variant: 'destructive' });
        return 0;
      }
      let added = 0;
      for (const file of list) {
        const parsed = await read(file);
        if (!parsed.ok) {
          toast({ title: t(`app_local_error_${parsed.error}`, { file: file.name }), variant: 'destructive' });
          continue;
        }
        const r = await local.add(project, file.name, parsed.data);
        if (!r) continue;
        active.set(r.view.id, true);
        if (added === 0 && map) zoomToExtent(map, parsed.data.extent);
        added += 1;
        toast({ title: t(r.kept ? 'app_local_added' : 'app_local_added_session', { title: r.view.title.en ?? file.name }) });
      }
      return added;
    },
    [project, local, active, map, t, read],
  );
}
