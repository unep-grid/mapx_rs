// SPDX-License-Identifier: GPL-3.0-or-later
import { Plus } from 'lucide-react';

import { defineEntry } from '@/catalog/entry';
import { forced, forcedState, INTERACTION_STATES, Row, sid } from '@/catalog/parts';

import { Button } from '../ui/button';

const VARIANTS = ['default', 'secondary', 'destructive', 'outline', 'ghost', 'link'] as const;

export default defineEntry({
  id: 'button',
  name: 'Button',
  group: 'Actions',
  status: 'migrating',
  file: 'components/ui/button.tsx',
  board: '04',
  purpose: 'The one action button: a quiet bordered rectangle with a text label.',
  use: [
    'Every action with a text label: Save, Close, Create, Delete, Add, Copy link.',
    'Window and dialog footers, form actions, inline actions in a body.',
  ],
  dontUse: [
    'Icon-only actions or window title bars: use Icon button (round).',
    'Map controls over the map: use Map control.',
    'Rows of tools in a list (Toolbox): use List button.',
    'Navigation to another page: use a link.',
  ],
  variants: [
    { name: 'default', when: 'Every action. Quiet bordered rectangle (board 04 "Confirm").' },
    {
      name: 'primary (target)',
      when: 'The one main action of a window or dialog (Save, Create): the ring-coloured border.',
    },
    {
      name: 'destructive',
      when: 'An action that deletes or discards: the danger colour. Target: outlined, not filled.',
    },
    { name: 'secondary, outline, ghost, link', when: 'Deprecated: being replaced by default.' },
  ],
  anatomy: [
    { part: 'label', role: 'A verb that says what happens: "Save", not "OK".' },
    { part: 'icon (optional)', role: 'Before the label, decorative (aria-hidden).' },
  ],
  a11y: [
    'A real <button>; type="button" unless it submits a form.',
    'Focus: the 2 px ring outline (focusRing).',
    'Disabled: native disabled, 50 % opacity, no pointer events.',
  ],
  tokens: ['border-faded', 'bg-background', 'bg-accent (hover)', 'ring (focus)', 'text-control'],
  decision: {
    choice:
      'One action button for the whole app: default, primary and destructive only, one size. secondary, outline, ghost, link and the pill-shaped roundButtonClass are removed as screens migrate.',
    why: 'Screens drifted into four button looks (pills in dialogs, filled sm in windows, ghost in toolbars). Board 04 shows one quiet bordered action; one look teaches users what is clickable.',
  },
  exports: ['buttonVariants', 'ButtonProps', 'Button'],
  examples: [
    {
      id: 'actions',
      title: 'A footer: close and the main action',
      render: () => (
        // #region actions
        <div className="flex gap-2">
          <Button type="button">Close</Button>
          <Button type="button">Save</Button>
        </div>
        // #endregion
      ),
    },
    {
      id: 'states',
      title: 'Every variant in every state',
      note: 'Hover, active and focus are drawn at rest from the component’s own classes.',
      render: () => (
        // #region states
        <div className="flex flex-col gap-3">
          {VARIANTS.map((variant) => (
            <Row key={variant} label={`${variant}: rest, hover, active, focus, disabled`}>
              {INTERACTION_STATES.map((state) => (
                <Button
                  key={state}
                  type="button"
                  variant={variant}
                  disabled={state === 'disabled'}
                  {...forced(forcedState(state))}
                  {...sid(`button/${variant}/${state}`)}>
                  {state === 'rest' ? 'Button' : state}
                </Button>
              ))}
            </Row>
          ))}
          <Row label="Sizes, with icon">
            {(['sm', 'default', 'lg'] as const).map((size) => (
              <Button key={size} type="button" size={size} {...sid(`button/size/${size}`)}>
                <Plus aria-hidden="true" />
                {size}
              </Button>
            ))}
          </Row>
        </div>
        // #endregion
      ),
    },
  ],
});
