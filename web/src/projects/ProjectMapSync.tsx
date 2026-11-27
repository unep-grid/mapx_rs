// SPDX-License-Identifier: GPL-3.0-or-later
// Applies the map settings of the current project when it opens, as legacy
// MapX does (docs/projects.md, "Map settings on open"): position, panning
// limit, projection, boundary type and highlighted countries. A position in
// the URL (#map=) wins over the project's for the first project only. The
// camera moves for a new project or a changed position only: a sign-in
// reloads the project, a saved highlight leaves the view where it is.
import { useEffect, useRef } from 'react';

import { useMap, useMapStyle } from '@/map/context';

import { applyProjectMap, clearProjectMap } from './apply-map';
import { useOptionalProjects } from './store';

export function ProjectMapSync({ positionInUrl }: { positionInUrl: boolean }) {
  const map = useMap();
  const style = useMapStyle();
  const { status, current } = useOptionalProjects();
  /** What was applied last: the whole settings, and the camera part. */
  const applied = useRef<{ all: string; camera: string } | null>(null);
  const first = useRef(true);

  useEffect(() => {
    if (!map || !style) return;
    if (!current) {
      // Settled without a project: clear the previous one's settings.
      if (status === 'ready' && applied.current) {
        clearProjectMap(map, style);
        applied.current = null;
      }
      return;
    }
    const all = `${current.id}|${JSON.stringify(current.map)}`;
    const camera = `${current.id}|${JSON.stringify(current.map.position)}`;
    if (all === applied.current?.all) return;
    const isFirst = first.current;
    const move = camera !== applied.current?.camera && !(isFirst && positionInUrl);
    applied.current = { all, camera };
    first.current = false;
    applyProjectMap(map, style, current.map, { move, animate: !isFirst });
  }, [map, style, status, current, positionInUrl]);

  return null;
}
