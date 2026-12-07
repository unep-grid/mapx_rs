// SPDX-License-Identifier: GPL-3.0-or-later
// The preview of a source (`GET /projects/{id}/sources/{source}/preview`):
// where its features are, for the thumbnail of the source picker.
import type { CoverageCell } from '@/components/coverage-thumbnail';

export interface SourceCoverage {
  /** West, south, east, north (WGS 84); null: nothing to draw. */
  extent: [number, number, number, number] | null;
  cols: number;
  rows: number;
  /** Cells that hold features; empty: the extent alone (a hosted file). */
  cells: CoverageCell[];
  /** Counted on a sample of a large layer. */
  sampled: boolean;
}

export type SourcePreview = (
  project: string,
  source: string,
  signal: AbortSignal,
) => Promise<SourceCoverage>;

const NOTHING: SourceCoverage = { extent: null, cols: 1, rows: 1, cells: [], sampled: false };
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const size = (v: unknown): number => (finite(v) && Number.isInteger(v) && v >= 1 ? v : 1);

/** The answer of the route; anything else: nothing to draw. */
export function decodeSourceCoverage(body: unknown): SourceCoverage {
  if (!isObject(body)) return NOTHING;
  const e = body.extent;
  const extent =
    Array.isArray(e) && e.length === 4 && e.every(finite)
      ? ([e[0], e[1], e[2], e[3]] as [number, number, number, number])
      : null;
  const [cols, rows] = [size(body.cols), size(body.rows)];
  const cells = (Array.isArray(body.cells) ? body.cells : []).flatMap((c): CoverageCell[] => {
    if (!Array.isArray(c) || c.length !== 3 || !c.every(finite)) return [];
    const [col, row, count] = c as [number, number, number];
    // Only cells of the grid, with something in them.
    return Number.isInteger(col) &&
      Number.isInteger(row) &&
      col >= 0 &&
      col < cols &&
      row >= 0 &&
      row < rows &&
      count > 0
      ? [[col, row, count]]
      : [];
  });
  return { extent, cols, rows, cells: extent ? cells : [], sampled: body.sampled === true };
}

export function createSourcePreview(fetchFn: typeof fetch = (...a) => fetch(...a)): SourcePreview {
  return async (project, source, signal) => {
    const url = `/api/projects/${encodeURIComponent(project)}/sources/${encodeURIComponent(source)}/preview`;
    const res = await fetchFn(url, { credentials: 'same-origin', signal });
    if (!res.ok) throw new Error(`source preview: ${res.status}`);
    return decodeSourceCoverage(await res.json());
  };
}

export const previewSource: SourcePreview = createSourcePreview();
