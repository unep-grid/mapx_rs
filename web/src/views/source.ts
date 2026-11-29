// SPDX-License-Identifier: GPL-3.0-or-later
// Where the views list comes from: the API, for the current project
// (`GET /api/projects/{id}/views`), or in the dev and e2e servers the fixture,
// in its own chunk. Either way the answer is untrusted JSON: ViewsProvider
// decodes it (decode.ts).
import type { ListState } from './list-state';

const MAX_GENERATED = 10_000;

/**
 * `?views=fixture` asks for the hand-written fixture, `?views=N` for N
 * generated views, in the dev and e2e servers only (`dev` is
 * `import.meta.env.DEV`, statically false in a build). Null: the API.
 */
export function viewsFixture(search: string, dev: boolean): { size: number | null } | null {
  if (!dev) return null;
  const raw = new URLSearchParams(search).get('views');
  if (raw === 'fixture') return { size: null };
  if (!raw || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return n > 0 ? { size: Math.min(n, MAX_GENERATED) } : null;
}

export async function loadFixture(size: number | null): Promise<unknown> {
  const fixture = await import('./fixture');
  const views = size === null ? fixture.HAND_WRITTEN : fixture.generateViews(size);
  // Grouped by category, as a project's list state would.
  return { views, state: fixture.categoryState(views) };
}

/** The views of a project the caller reads and its list state, as the API answers (`{views, state}`); rejects on an error answer. */
export async function fetchProjectViews(
  id: string,
  signal: AbortSignal,
  fetchFn: typeof fetch = (...a) => fetch(...a),
): Promise<unknown> {
  const res = await fetchFn(`/api/projects/${encodeURIComponent(id)}/views`, {
    credentials: 'same-origin',
    signal,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body: unknown = await res.json();
  return typeof body === 'object' && body !== null && 'views' in body ? body : null;
}

/** Saves the list state of a project (admins, `PUT /api/projects/{id}/views-state`); false when refused. */
export async function saveViewsState(
  id: string,
  state: ListState,
  fetchFn: typeof fetch = (...a) => fetch(...a),
): Promise<boolean> {
  const res = await fetchFn(`/api/projects/${encodeURIComponent(id)}/views-state`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ state }),
  });
  return res.ok;
}

/** Views to put on the map once the project is shown (legacy `viewsOpen`, a direct link): ids, comma separated. */
export function viewsOpenParam(search: string): string[] {
  const raw = new URLSearchParams(search).get('viewsOpen') ?? '';
  return [
    ...new Set(
      raw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => /^[A-Za-z0-9_-]{1,64}$/.test(s)),
    ),
  ].slice(0, 50);
}

/** One view as read in a project, a view of the catalog included (a temporary view); null when refused. */
export async function fetchProjectView(
  project: string,
  view: string,
  fetchFn: typeof fetch = (...a) => fetch(...a),
): Promise<unknown> {
  const res = await fetchFn(
    `/api/projects/${encodeURIComponent(project)}/views/${encodeURIComponent(view)}`,
    { credentials: 'same-origin' },
  );
  if (!res.ok) return null;
  const body: unknown = await res.json();
  return typeof body === 'object' && body !== null && 'view' in body
    ? (body as { view: unknown }).view
    : null;
}
