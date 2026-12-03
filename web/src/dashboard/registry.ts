// SPDX-License-Identifier: GPL-3.0-or-later
// Built-in dashboard widgets by kind (widgets.ts). A view type declares the
// kinds it uses (`ViewTypeModule.widgets`); each widget is a React component
// of its own module, loaded with `lazy` when it is heavy (charts, players).
import { lazy } from 'react';

import { ZARTIGL_WIDGETS } from '../views/view-types/vz';
import type { WidgetRegistry } from './widgets';

export const WIDGETS: WidgetRegistry = {
  [ZARTIGL_WIDGETS.time]: lazy(() => import('./zartigl/TimeWidget')),
  [ZARTIGL_WIDGETS.depth]: lazy(() => import('./zartigl/DepthWidget')),
  [ZARTIGL_WIDGETS.series]: lazy(() => import('./zartigl/SeriesWidget')),
};
