// SPDX-License-Identifier: GPL-3.0-or-later
// Where the views list comes from: the API, for the current project
// (`GET /api/projects/{id}/views`), or in the dev and e2e servers the fixture,
// in its own chunk. Either way the answer is untrusted JSON: ViewsProvider
// decodes it (decode.ts).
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
  return size === null ? fixture.HAND_WRITTEN : fixture.generateViews(size);
}

/** The views of a project the caller reads, as the API lists them (`{views}`); rejects on an error answer. */
export async function fetchProjectViews(id: string, signal: AbortSignal, fetchFn: typeof fetch = (...a) => fetch(...a)): Promise<unknown> {
  const res = await fetchFn(`/api/projects/${encodeURIComponent(id)}/views`, { credentials: 'same-origin', signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body: unknown = await res.json();
  return typeof body === 'object' && body !== null && 'views' in body ? body.views : null;
}
