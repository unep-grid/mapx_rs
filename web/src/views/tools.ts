// SPDX-License-Identifier: GPL-3.0-or-later
// Read tools of a view (docs/views.md, "View tools"): where a view is
// (its stored extent, the bounds of a raster source, else the API, which
// reads the source table), and moving the map there.
import type { ViewItem } from './types';
import { can } from './view-types';

/** [west, south, east, north], degrees. */
export type Extent = [number, number, number, number];

/** The extent of a view, or null when none is known. */
export async function viewExtent(
  view: ViewItem,
  project: string | null,
  fetchFn: typeof fetch = (...a) => fetch(...a),
): Promise<Extent | null> {
  if (view.extent) return [view.extent.lng1, view.extent.lat1, view.extent.lng2, view.extent.lat2];
  if (view.raster?.bounds) return view.raster.bounds;
  // The API: the metadata box of the source, or (vector) the extent of its features.
  if (!project || !can(view, 'serverExtent')) return null;
  try {
    const res = await fetchFn(
      `/api/projects/${encodeURIComponent(project)}/views/${encodeURIComponent(view.id)}/extent`,
      { credentials: 'same-origin' },
    );
    if (!res.ok) return null;
    const body: unknown = await res.json();
    const e = typeof body === 'object' && body !== null && 'extent' in body ? body.extent : null;
    if (
      !Array.isArray(e) ||
      e.length !== 4 ||
      !e.every((v) => typeof v === 'number' && Number.isFinite(v))
    )
      return null;
    const [w, s, east, n] = e as Extent;
    return s <= n && w <= east ? [w, s, east, n] : null;
  } catch {
    return null;
  }
}

/** The map methods the tools use. */
export interface ToolMap {
  fitBounds(
    bounds: [[number, number], [number, number]],
    options?: { padding?: number; maxZoom?: number },
  ): unknown;
}

/** Fits the map to an extent, as legacy (a little padding; a point does not zoom past 16). */
export function zoomToExtent(map: ToolMap, [w, s, e, n]: Extent): void {
  map.fitBounds(
    [
      [w, s],
      [e, n],
    ],
    { padding: 40, maxZoom: 16 },
  );
}
