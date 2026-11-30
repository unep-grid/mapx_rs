// SPDX-License-Identifier: GPL-3.0-or-later
import { Layers, Maximize2, PanelLeft, PanelRight, Settings, X } from 'lucide-react';

import { defineEntry } from '@/gallery/entry';
import { forced, forcedState, INTERACTION_STATES, Row, sid } from '@/gallery/parts';

import { IconButton } from './icon-button';

const VARIANTS = ['default', 'secondary', 'destructive', 'outline', 'ghost', 'link'] as const;

export default defineEntry({
  id: 'icon-button',
  name: 'Icon button',
  group: 'Actions',
  status: 'migrating',
  file: 'components/icon-button.tsx',
  board: '03, 04',
  purpose: 'The action button with an icon and no label: the same button, round.',
  use: [
    'Window and dialog title bars: left half, right half, maximize, close.',
    'Panel headers and small tool rows where a label does not fit.',
  ],
  dontUse: [
    'An action a word says better: use Button.',
    'Map controls over the map (40 px, filled when on): use Map control.',
    'View card actions: use the view item action bar.',
  ],
  variants: [
    {
      name: 'round (target)',
      when: 'Every icon button: 32 px circle, faded border (board 04 card spec: control = circle).',
    },
    { name: 'pressed', when: 'A toggle (a window layout): aria-pressed, ring border.' },
  ],
  anatomy: [
    { part: 'icon', role: 'lucide, named by MapX role in components/icons.ts; decorative.' },
    { part: 'name', role: 'aria-label, required by the type: the button has no visible text.' },
  ],
  a11y: [
    'aria-label is required (the props type enforces it).',
    'A toggle exposes aria-pressed.',
    'A tooltip may repeat the name; it never replaces it.',
  ],
  tokens: ['border-faded', 'bg-accent (hover)', 'ring (focus, pressed)'],
  decision: {
    choice:
      'Header and title-bar buttons are the Button, round: one 32 px circle, one border, one hover. The window’s private iconButton string and the dialog’s 24 px dialogCloseClass are removed.',
    why: 'Windows and dialogs each drew their own close button (24, 32, 36 px); the user asked for header buttons that are the action buttons, only round.',
  },
  exports: ['IconButtonProps', 'IconButton'],
  examples: [
    {
      id: 'title-bar',
      title: 'Title bar buttons',
      render: () => (
        // #region title-bar
        <div className="flex items-center gap-1.5">
          <IconButton aria-label="Left half of the screen" variant="outline">
            <PanelLeft />
          </IconButton>
          <IconButton aria-label="Right half of the screen" variant="outline" aria-pressed>
            <PanelRight />
          </IconButton>
          <IconButton aria-label="Maximize" variant="outline">
            <Maximize2 />
          </IconButton>
          <IconButton aria-label="Close" variant="outline">
            <X />
          </IconButton>
        </div>
        // #endregion
      ),
    },
    {
      id: 'states',
      title: 'Every variant in every state',
      render: () => (
        // #region states
        <div className="flex flex-col gap-3">
          {VARIANTS.map((variant) => (
            <Row key={variant} label={`${variant}: rest, hover, active, focus, disabled`}>
              {INTERACTION_STATES.map((state) => (
                <IconButton
                  key={state}
                  aria-label={`Settings (${variant}, ${state})`}
                  variant={variant}
                  disabled={state === 'disabled'}
                  {...forced(forcedState(state))}
                  {...sid(`icon-button/${variant}/${state}`)}>
                  <Settings />
                </IconButton>
              ))}
            </Row>
          ))}
          <Row label="Sizes: sm, default, lg">
            {(['sm', 'default', 'lg'] as const).map((size) => (
              <IconButton
                key={size}
                aria-label={`Layers (${size})`}
                size={size}
                variant="outline"
                {...sid(`icon-button/size/${size}`)}>
                <Layers />
              </IconButton>
            ))}
          </Row>
        </div>
        // #endregion
      ),
    },
  ],
});
