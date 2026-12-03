// SPDX-License-Identifier: GPL-3.0-or-later
// Sizes of the dashboard panel and its widget cards (components/dashboard.tsx), in a
// plain module so code without JSX (view decoding, workers) can name them.

export type DashboardLayout = 'fit' | 'half-width' | 'half-height' | 'full';
export type WidgetWidth = 'sm' | 'md' | 'lg' | 'full';
export type WidgetHeight = 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'auto';
