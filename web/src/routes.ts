// SPDX-License-Identifier: GPL-3.0-or-later
// Top-level pages by URL path. No router library: two pages so far; the map
// shell (web/src/shell/) is at `/`.

export type Route = 'home' | 'gallery';

/** Page for a URL path; unknown paths show the home page. */
export function routeFor(pathname: string): Route {
  const path = pathname.replace(/\/+$/, '') || '/';
  return path === '/gallery' ? 'gallery' : 'home';
}
