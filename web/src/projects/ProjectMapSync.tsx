// SPDX-License-Identifier: GPL-3.0-or-later
// Applies the map settings of the current project when it opens, as legacy
// MapX does (docs/projects.md, "Map settings on open"): position, panning
// limit, projection, boundary type and highlighted countries. A position in
// the URL (#map=) wins over the project's for the first project only; the
// same settings are never applied twice (a sign-in reloads the project).
import { useEffect, useRef } from 'react';

import { useMap, useMapStyle } from '@/map/context';

import { applyProjectMap } from './apply-map';
import { useOptionalProjects } from './store';

export function ProjectMapSync({ positionInUrl }: { positionInUrl: boolean }) {
  const map = useMap();
  const style = useMapStyle();
  const { current } = useOptionalProjects();
  const applied = useRef<string | null>(null);
  const first = useRef(true);

  useEffect(() => {
    if (!map || !style || !current) return;
    const key = `${current.id}|${JSON.stringify(current.map)}`;
    if (key === applied.current) return;
    const isFirst = first.current;
    applied.current = key;
    first.current = false;
    applyProjectMap(map, style, current.map, { move: !(isFirst && positionInUrl), animate: !isFirst });
  }, [map, style, current, positionInUrl]);

  return null;
}
