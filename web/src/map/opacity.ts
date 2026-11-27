// SPDX-License-Identifier: GPL-3.0-or-later
// The opacity paint property of each MapLibre layer type (legacy
// `viewSetOpacity`: `<type>-opacity`, `icon-opacity` for symbols).
export const OPACITY_PROPERTY: Partial<Record<string, string>> = {
  fill: 'fill-opacity',
  line: 'line-opacity',
  circle: 'circle-opacity',
  symbol: 'icon-opacity',
  raster: 'raster-opacity',
  'fill-extrusion': 'fill-extrusion-opacity',
  heatmap: 'heatmap-opacity',
};
