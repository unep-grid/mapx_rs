// SPDX-License-Identifier: GPL-3.0-or-later
import { Bell } from 'lucide-react';

import { defineEntry } from '@/gallery/entry';
import { Row, sid, Specimen } from '@/gallery/parts';

import { IconButton } from '../icon-button';
import { Tooltip, TooltipContent, tooltipContentClass, TooltipTrigger } from '../ui/tooltip';

export default defineEntry({
  id: 'tooltip',
  name: 'Tooltip',
  group: 'Overlays',
  status: 'stable',
  file: 'components/ui/tooltip.tsx',
  purpose: 'A short hint on hover or keyboard focus: the name of an icon button and its shortcut.',
  use: ['Icon buttons, map controls, badges.'],
  dontUse: [
    'Anything a user must read to act: put it in the interface.',
    'Interactive content: Popover.',
  ],
  a11y: ['Shown on focus as on hover; Escape hides it; it repeats the name, never replaces it.'],
  tokens: ['foreground (surface)', 'background (text)'],
  decision: {
    choice: 'Tooltips only repeat what aria-label says.',
    why: 'Touch users never see them.',
  },
  exports: [
    'tooltipContentClass',
    'TooltipProvider',
    'Tooltip',
    'TooltipTrigger',
    'TooltipContent',
  ],
  examples: [
    {
      id: 'live',
      title: 'Shown on hover or keyboard focus',
      render: () => (
        // #region live
        <Tooltip>
          <TooltipTrigger asChild>
            <IconButton aria-label="Notifications" variant="outline" {...sid('tooltip/trigger')}>
              <Bell />
            </IconButton>
          </TooltipTrigger>
          <TooltipContent>Notifications (N)</TooltipContent>
        </Tooltip>
        // #endregion
      ),
    },
    {
      id: 'static',
      title: 'Shown (static preview)',
      render: () => (
        // #region static
        <Row label="Shown">
          <Specimen>
            <div className={tooltipContentClass} {...sid('tooltip/shown')}>
              Notifications (N)
            </div>
          </Specimen>
        </Row>
        // #endregion
      ),
    },
  ],
});
