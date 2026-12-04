// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/gallery/entry';

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '../ui/context-menu';

export default defineEntry({
  id: 'context-menu',
  name: 'Context menu',
  group: 'Overlays',
  status: 'stable',
  file: 'components/ui/context-menu.tsx',
  purpose: 'Actions on a right click (or long press), the same items as a dropdown menu.',
  use: ['The map context menu: a shortcut to actions that also exist elsewhere.'],
  dontUse: ['The only way to an action: every item must be reachable without a right click.'],
  a11y: ['Shift+F10 or the context menu key opens it from the keyboard; arrow keys, Escape.'],
  tokens: ['background', 'accent (highlighted)'],
  decision: {
    choice: 'Shares the dropdown menu look (menuContentClass, menuItemClass).',
    why: 'Two menus, one grammar.',
  },
  exports: [
    'ContextMenu',
    'ContextMenuTrigger',
    'ContextMenuContent',
    'ContextMenuItem',
    'ContextMenuLabel',
    'ContextMenuSeparator',
  ],
  examples: [
    {
      id: 'live',
      title: 'Right click the area',
      render: () => (
        // #region live
        <ContextMenu>
          <ContextMenuTrigger className="flex h-28 items-center justify-center rounded-lg border border-dashed text-small text-muted-foreground">
            Right click here
          </ContextMenuTrigger>
          <ContextMenuContent className="w-52">
            <ContextMenuLabel>Map</ContextMenuLabel>
            <ContextMenuItem>Copy coordinates</ContextMenuItem>
            <ContextMenuItem>Zoom here</ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem>Measure a distance</ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
        // #endregion
      ),
    },
  ],
});
