// SPDX-License-Identifier: GPL-3.0-or-later
// Dashboard widgets (docs/views.md, "Dashboard"): typed built-in modules a
// view type declares (`ViewTypeModule.widgets`), plus the widgets of a stored
// MapX 1 dashboard, shown but never run (docs/user-code.md). A widget lives
// while its view is switched on: mounted with it, unmounted when it goes,
// whether the dashboard panel is open or not.
import type { ComponentType } from 'react';

import type { DashboardLayout, WidgetHeight, WidgetWidth } from '../lib/dashboard-sizes';
import type { ViewItem } from '../views/types';

/** The kind of a stored MapX 1 widget: a script, never run here. */
export const LEGACY_WIDGET = 'legacy';

export interface WidgetSpec {
  /** Unique among the widgets of its view. */
  readonly key: string;
  /** A key of the widget registry (registry.ts), or `legacy`. */
  readonly kind: string;
  readonly width: WidgetWidth;
  readonly height: WidgetHeight;
  /** Opens the dashboard when its view is switched on. */
  readonly opens?: boolean;
}

/** What a built-in widget receives. */
export interface WidgetProps {
  readonly view: ViewItem;
  readonly spec: WidgetSpec;
}

/** Built-in widgets by kind. */
export type WidgetRegistry = Readonly<Record<string, ComponentType<WidgetProps>>>;

/** The stored dashboard of a view (`data.dashboard`, legacy.ts). */
export interface DashboardSpec {
  readonly widgets: readonly WidgetSpec[];
  readonly layout: DashboardLayout;
  /** Stays closed when its view is switched on (legacy `panel_init_close`). */
  readonly closed: boolean;
}
