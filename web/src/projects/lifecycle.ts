// SPDX-License-Identifier: GPL-3.0-or-later
// Project archive, restore and featured rank (docs/projects.md, "Archive"):
// root and the project creators archive and restore; root features.
import type { Answer } from './delete';

async function put<T>(
  path: string,
  body: unknown,
  read: (b: Record<string, unknown>) => T,
  fetchFn: typeof fetch,
): Promise<Answer<T>> {
  try {
    const res = await fetchFn(path, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json: unknown = await res.json().catch(() => null);
    const obj = typeof json === 'object' && json !== null ? (json as Record<string, unknown>) : {};
    if (!res.ok)
      return { ok: false, error: typeof obj.error === 'string' ? obj.error : `http_${res.status}` };
    return { ok: true, value: read(obj) };
  } catch {
    return { ok: false, error: 'network' };
  }
}

const path = (id: string, what: string) => `/api/projects/${encodeURIComponent(id)}/${what}`;

/** Archives (`on`) or restores a project; the answer is its archived flag. */
export const setArchived = (
  id: string,
  on: boolean,
  fetchFn: typeof fetch = (...a) => fetch(...a),
): Promise<Answer<boolean>> =>
  put(path(id, 'archived'), { archived: on }, (b) => b.archived === true, fetchFn);

/** Features (`on`, at the end) or unfeatures a project; the answer is its rank. */
export const setFeatured = (
  id: string,
  on: boolean,
  fetchFn: typeof fetch = (...a) => fetch(...a),
): Promise<Answer<number | null>> =>
  put(
    path(id, 'featured'),
    { featured: on },
    (b) => (typeof b.featuredRank === 'number' ? b.featuredRank : null),
    fetchFn,
  );
