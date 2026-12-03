// SPDX-License-Identifier: GPL-3.0-or-later
import { Crosshair, Maximize2, PanelLeft, PanelRight, Pencil, Settings, X } from 'lucide-react';

import { defineEntry } from '@/gallery/entry';
import { forced, forcedState, INTERACTION_STATES, Row, sid } from '@/gallery/parts';

import { IconButton } from './icon-button';

export default defineEntry({
  id: 'icon-button',
  name: 'Icon button',
  group: 'Actions',
  status: 'stable',
  file: 'components/icon-button.tsx',
  purpose:
    'The 32 px round icon button used in window title bars, dialog close buttons, and toolbars.',
  use: [
    'Window and dialog title bars: left half, right half, maximize, close.',
    'Panel headers and compact tool rows where a label does not fit.',
  ],
  dontUse: [
    'An action a word says better: use Button.',
    'Map controls over the map (40 px, filled when on): use Map control.',
    'View card actions: use the view item action bar.',
  ],
  variants: [
    {
      name: 'round (default)',
      when: '32 px circle, faded border — title bars, dialogs, toolbars.',
    },
    { name: 'square', when: '24 px compact square — dense table cells and inline row actions.' },
    { name: 'pressed', when: 'A toggle (window layout, theme flag): aria-pressed, ring border.' },
  ],
  a11y: ['aria-label is required (enforced by TypeScript props).', 'Toggles expose aria-pressed.'],
  tokens: ['border-faded', 'bg-background', 'bg-accent (hover, pressed)', 'ring (focus, pressed)'],
  decision: {
    choice: 'One 32 px round IconButton shared by FloatingWindow, Dialog, and toolbars.',
    why: 'Replaces private titleBarButton and 24 px dialogCloseClass styles with one consistent round control.',
  },
  exports: ['BareIconButtons', 'IconButtonProps', 'IconButton'],
  examples: [
    {
      id: 'title-bar',
      title: 'Title bar buttons (layout toggles and close)',
      render: () => (
        <div className="flex items-center gap-1.5">
          <IconButton aria-label="Left half of the screen">
            <PanelLeft aria-hidden="true" />
          </IconButton>
          <IconButton aria-label="Right half of the screen" aria-pressed>
            <PanelRight aria-hidden="true" />
          </IconButton>
          <IconButton aria-label="Maximize">
            <Maximize2 aria-hidden="true" />
          </IconButton>
          <IconButton aria-label="Close">
            <X aria-hidden="true" />
          </IconButton>
        </div>
      ),
    },
    {
      id: 'states',
      title: 'States: rest, hover, active, focus, pressed, disabled',
      render: () => (
        <Row label="Round 32 px icon button">
          {INTERACTION_STATES.map((state) => (
            <IconButton
              key={state}
              aria-label={`Settings (${state})`}
              disabled={state === 'disabled'}
              {...forced(forcedState(state))}
              {...sid(`icon-button/${state}`)}>
              <Settings aria-hidden="true" />
            </IconButton>
          ))}
          <IconButton aria-label="Settings (pressed)" aria-pressed {...sid('icon-button/pressed')}>
            <Settings aria-hidden="true" />
          </IconButton>
        </Row>
      ),
    },
    {
      id: 'square-dense',
      title: 'Compact square (24 px) for dense table cells',
      render: () => (
        <Row label="Square 24 px icon buttons">
          <IconButton shape="square" aria-label="Edit geometry">
            <Pencil aria-hidden="true" />
          </IconButton>
          <IconButton shape="square" aria-label="Zoom to feature">
            <Crosshair aria-hidden="true" />
          </IconButton>
          <IconButton shape="square" aria-label="Edit geometry (disabled)" disabled>
            <Pencil aria-hidden="true" />
          </IconButton>
        </Row>
      ),
    },
  ],
});
