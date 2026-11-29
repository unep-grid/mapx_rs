// SPDX-License-Identifier: GPL-3.0-or-later
// Summary of the source of a vector view for its filters (docs/views.md,
// "Filters"): `GET /projects/{p}/views/{v}/summary`, decoded as untrusted.

export type AttributeSummary =
  | { kind: 'number'; min: number; max: number }
  | { kind: 'text'; values: readonly { value: string; count: number }[]; truncated: boolean };

export interface ViewSummary {
  attribute: AttributeSummary | null;
  /** Range of `mx_t0` / `mx_t1`, as stored (seconds). */
  time: { min: number; max: number } | null;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function decodeAttribute(a: unknown): AttributeSummary | null {
  if (!isObject(a)) return null;
  if (a.kind === 'number' && finite(a.min) && finite(a.max) && a.min <= a.max)
    return { kind: 'number', min: a.min, max: a.max };
  if (a.kind === 'text' && Array.isArray(a.values)) {
    const values = a.values.flatMap((v) =>
      isObject(v) && typeof v.value === 'string' && finite(v.count)
        ? [{ value: v.value, count: v.count }]
        : [],
    );
    return { kind: 'text', values, truncated: a.truncated === true };
  }
  return null;
}

export function decodeSummary(body: unknown): ViewSummary {
  if (!isObject(body)) return { attribute: null, time: null };
  const t = body.time;
  const time =
    isObject(t) && finite(t.min) && finite(t.max) && t.min <= t.max
      ? { min: t.min, max: t.max }
      : null;
  return { attribute: decodeAttribute(body.attribute), time };
}

/** The summary of a view, or null when the API has none (or fails). */
export async function viewSummary(
  project: string,
  view: string,
  signal?: AbortSignal,
  fetchFn: typeof fetch = (...a) => fetch(...a),
): Promise<ViewSummary | null> {
  try {
    const res = await fetchFn(
      `/api/projects/${encodeURIComponent(project)}/views/${encodeURIComponent(view)}/summary`,
      {
        credentials: 'same-origin',
        signal,
      },
    );
    if (!res.ok) return null;
    return decodeSummary(await res.json());
  } catch {
    return null;
  }
}
