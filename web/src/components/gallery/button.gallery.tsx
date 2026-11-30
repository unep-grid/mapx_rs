// SPDX-License-Identifier: GPL-3.0-or-later
import { Plus } from 'lucide-react';

import { defineEntry } from '@/gallery/entry';
import { forced, forcedState, INTERACTION_STATES, Row, sid } from '@/gallery/parts';

import { Button } from '../ui/button';

const VARIANTS = ['default', 'primary', 'destructive'] as const;

export default defineEntry({
  id: 'button',
  name: 'Button',
  group: 'Actions',
  status: 'stable',
  file: 'components/ui/button.tsx',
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
    { name: 'default', when: 'Every standard action. Quiet bordered rectangle.' },
    {
      name: 'primary',
      when: 'The one main action of a window or dialog (Save, Create): ring border.',
    },
    { name: 'destructive', when: 'An action that deletes or discards: danger outline.' },
  ],
  a11y: [
    'A real <button>; type="button" unless it submits a form.',
    'Focus: the 2 px ring outline (focusRing).',
    'Disabled: native disabled, 50 % opacity, no pointer events.',
  ],
  tokens: [
    'border-faded',
    'bg-background',
    'bg-accent (hover)',
    'ring (primary, focus)',
    'destructive',
  ],
  decision: {
    choice: 'One action button grammar: default, primary and destructive only.',
    why: 'Eliminates competing pill, filled, and ghost button styles across dialogs and windows.',
  },
  exports: ['buttonVariants', 'ButtonProps', 'Button'],
  examples: [
    {
      id: 'actions',
      title: 'Footer pair: secondary close and primary action',
      render: () => (
        <div className="flex gap-2">
          <Button type="button">Close</Button>
          <Button type="button" variant="primary">
            Save
          </Button>
          <Button type="button" variant="destructive">
            Delete
          </Button>
        </div>
      ),
    },
    {
      id: 'states',
      title: 'Canonical variants in every state',
      render: () => (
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
            {(['sm', 'default'] as const).map((size) => (
              <Button key={size} type="button" size={size} {...sid(`button/size/${size}`)}>
                <Plus aria-hidden="true" />
                {size}
              </Button>
            ))}
          </Row>
        </div>
      ),
    },
  ],
});
