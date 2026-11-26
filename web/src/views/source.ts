// SPDX-License-Identifier: GPL-3.0-or-later
// Where the views list comes from. Today the fixture, in its own chunk; in
// M4 a fetch of the project's views. Either way the answer is untrusted JSON:
// ViewsProvider decodes it (decode.ts).
const MAX_GENERATED = 10_000;

/**
 * `?views=N` asks for N generated views instead of the hand-written set, in
 * the dev and e2e servers only (`dev` is `import.meta.env.DEV`, statically
 * false in a build). Null: the hand-written set.
 */
export function fixtureSize(search: string, dev: boolean): number | null {
  if (!dev) return null;
  const raw = new URLSearchParams(search).get('views');
  if (!raw || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return n > 0 ? Math.min(n, MAX_GENERATED) : null;
}

export async function loadViews(size: number | null = fixtureSize(window.location.search, import.meta.env.DEV)): Promise<unknown> {
  const fixture = await import('./fixture');
  return size === null ? fixture.HAND_WRITTEN : fixture.generateViews(size);
}
