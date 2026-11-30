// SPDX-License-Identifier: GPL-3.0-or-later
import { Info } from 'lucide-react';

import { defineEntry } from '@/catalog/entry';
import { Row, sid, Specimen } from '@/catalog/parts';
import { cn } from '@/lib/utils';

import { Button } from '../ui/button';
import { Popover, PopoverContent, popoverContentClass, PopoverTrigger } from '../ui/popover';

export default defineEntry({
  id: 'popover',
  name: 'Popover',
  group: 'Overlays',
  status: 'stable',
  file: 'components/ui/popover.tsx',
  purpose:
    'A small panel anchored to its trigger: details or a few controls, closed by a click outside.',
  use: ['Details of a layer, a short settings group next to its button, the views filter menu.'],
  dontUse: [
    'Lists of actions: Dropdown menu.',
    'A form or an editor: a window.',
    'A hint on hover: Tooltip.',
  ],
  a11y: [
    'Radix Popover: role dialog, named (aria-label); Escape closes, focus back to the trigger.',
  ],
  tokens: ['popover', 'shadow', 'radius 10'],
  decision: {
    choice: 'Popovers stay small; anything larger is a window.',
    why: 'A popover closes on any outside click: long work would be lost.',
  },
  exports: [
    'floatingMotion',
    'popoverContentClass',
    'Popover',
    'PopoverTrigger',
    'PopoverContent',
    'PopoverAnchor',
  ],
  examples: [
    {
      id: 'live',
      title: 'Open on demand',
      render: () => (
        // #region live
        <Popover>
          <PopoverTrigger asChild>
            <Button type="button" variant="outline" {...sid('popover/trigger')}>
              <Info aria-hidden="true" />
              Open popover
            </Button>
          </PopoverTrigger>
          <PopoverContent aria-label="Layer details" className="flex flex-col gap-2">
            <p className="text-small">Forest cover</p>
            <p className="text-small text-muted-foreground">Tree canopy above 30 %, 2020.</p>
            <Button type="button" size="sm" variant="secondary" className="self-start">
              Zoom to layer
            </Button>
          </PopoverContent>
        </Popover>
        // #endregion
      ),
    },
    {
      id: 'static',
      title: 'Open (static preview)',
      render: () => (
        // #region static
        <Row label="Open">
          <Specimen>
            <div
              className={cn(popoverContentClass, 'flex flex-col gap-2')}
              {...sid('popover/open')}>
              <p className="text-small">Forest cover</p>
              <p className="text-small text-muted-foreground">Tree canopy above 30 %, 2020.</p>
            </div>
          </Specimen>
        </Row>
        // #endregion
      ),
    },
  ],
});
