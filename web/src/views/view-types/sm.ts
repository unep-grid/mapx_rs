// SPDX-License-Identifier: GPL-3.0-or-later
// Story maps (`sm`): read and edited by the story player (later items).
import type { ViewTypeModule } from './contract';

export const sm: ViewTypeModule = {
  type: 'sm',
  decode: () => ({ vector: null, raster: null }),
  capabilities: () => new Set(['story', 'editStory', 'edit', 'delete', 'share']),
  notDrawn: () => 'app_view_story_later',
  renderer: null,
  vectorStyle: false,
};
