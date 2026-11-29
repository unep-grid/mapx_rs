// SPDX-License-Identifier: GPL-3.0-or-later
// EPSG coordinate systems by code or name (`GET /api/epsg`, PostGIS `spatial_ref_sys`).
export interface Epsg {
  srid: number;
  name: string;
}

export async function searchEpsg(
  q: string,
  signal?: AbortSignal,
  fetchFn: typeof fetch = (...a) => fetch(...a),
): Promise<Epsg[]> {
  const res = await fetchFn(`/api/epsg?q=${encodeURIComponent(q)}`, { signal });
  if (!res.ok) return [];
  const body = (await res.json()) as { codes?: unknown };
  return Array.isArray(body.codes)
    ? body.codes.filter(
        (c): c is Epsg => typeof c?.srid === 'number' && typeof c?.name === 'string',
      )
    : [];
}
