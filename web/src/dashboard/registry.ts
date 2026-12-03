// SPDX-License-Identifier: GPL-3.0-or-later
// Built-in dashboard widgets by kind (widgets.ts). A view type declares the
// kinds it uses (`ViewTypeModule.widgets`); each widget is a React component
// of its own module, loaded with `lazy` when it is heavy (charts, players).
// The first ones come with the zartigl views (TODO 7: time, depth, playback).
import type { WidgetRegistry } from './widgets';

export const WIDGETS: WidgetRegistry = {};
