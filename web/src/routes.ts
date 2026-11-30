// SPDX-License-Identifier: GPL-3.0-or-later
// Top-level pages by URL path. No router library: two pages so far; the map
// shell (web/src/shell/) is at `/`, the MapX UI Catalog at `/catalog`
// (`/gallery`, its former name, still opens it).

export type Route = 'home' | 'catalog';

/** Page for a URL path; unknown paths show the home page. */
export function routeFor(pathname: string): Route {
  const path = pathname.replace(/\/+$/, '') || '/';
  return path === '/catalog' || path === '/gallery' ? 'catalog' : 'home';
}
