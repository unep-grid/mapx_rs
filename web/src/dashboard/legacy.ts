// SPDX-License-Identifier: GPL-3.0-or-later
// The stored dashboard of a MapX 1 view (`data.dashboard`: widgets with a
// script, a layout, `panel_init_close`, `disabled`). Its widgets keep their
// place and size in the dashboard but their scripts are never run: the
// sandbox (TODO 7b, docs/user-code.md) decides their future. Nothing here
// trusts the input: unusable values become a default, never an exception.
import type { DashboardLayout, WidgetHeight, WidgetWidth } from '../lib/dashboard-sizes';

import { type DashboardSpec, LEGACY_WIDGET, type WidgetSpec } from './widgets';

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Pixels of a legacy size: a number, or a string with one (`200`, `"x50"`, `"150px"`). */
function pixels(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : null;
  if (typeof v !== 'string') return null;
  const m = /\d+(?:\.\d+)?/.exec(v);
  return m ? Number(m[0]) : null;
}

/** Legacy widths (50–500 px, grid of 50) on the grid's spans (a column ≈ 170 px). */
export function widthOf(v: unknown): WidgetWidth {
  const px = pixels(v);
  if (px === null) return 'md';
  if (px <= 150) return 'sm';
  if (px <= 300) return 'md';
  if (px <= 500) return 'lg';
  return 'full';
}

/** Legacy heights (50–500 px) on the card heights. */
export function heightOf(v: unknown): WidgetHeight {
  const px = pixels(v);
  if (px === null) return 'sm';
  if (px <= 50) return 'xs';
  if (px <= 150) return 'sm';
  if (px <= 250) return 'md';
  if (px <= 350) return 'lg';
  return 'xl';
}

const LAYOUTS: Record<string, DashboardLayout> = {
  fit: 'fit',
  auto: 'fit',
  vertical: 'half-width',
  horizontal: 'half-height',
  full: 'full',
};

/** The dashboard of a view's data; null without widgets or when disabled. */
export function decodeDashboard(value: unknown): DashboardSpec | null {
  if (!isObject(value) || value.disabled === true || !Array.isArray(value.widgets)) return null;
  const widgets: WidgetSpec[] = [];
  value.widgets.forEach((w, i) => {
    if (!isObject(w) || w.disabled === true) return;
    widgets.push({
      key: `legacy-${i}`,
      kind: LEGACY_WIDGET,
      width: widthOf(w.width),
      height: heightOf(w.height),
    });
  });
  if (widgets.length === 0) return null;
  const layout = typeof value.layout === 'string' ? LAYOUTS[value.layout] : undefined;
  return { widgets, layout: layout ?? 'fit', closed: value.panel_init_close === true };
}
