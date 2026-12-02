// SPDX-License-Identifier: GPL-3.0-or-later
// Custom code views (`cc`): user-written methods, read in a later version;
// developers edit the code (ViewCodeEditor.tsx).
import type { ViewTypeModule } from './contract';

export const cc: ViewTypeModule = {
  type: 'cc',
  decode: () => ({ vector: null, raster: null }),
  capabilities: () =>
    new Set(['reset', 'download', 'edit', 'dashboard', 'editCode', 'delete', 'share']),
  notDrawn: () => 'app_view_code_later',
  renderer: null,
  vectorStyle: false,
};
