// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * MapX view type colours (vector, raster, GeoJSON, story map, custom code):
 * theme-independent, from the MapX design reference (legacy
 * mx_variables.css). The interface reads them as `--mx_ui_view_*` from
 * index.css; the map needs concrete values, so they are also here.
 * view-colors.test.ts keeps both equal.
 */
export const VIEW_COLORS = {
  vt: 'hsl(118, 100%, 45%)',
  rt: 'hsl(307, 84%, 41%)',
  gj: 'hsl(30, 100%, 50%)',
  sm: 'hsl(216, 42%, 45%)',
  cc: 'hsl(348, 100%, 50%)',
} as const;

export type ViewColorKey = keyof typeof VIEW_COLORS;
