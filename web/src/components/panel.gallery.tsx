// SPDX-License-Identifier: GPL-3.0-or-later
import { Plus } from 'lucide-react';

import { defineEntry } from '@/gallery/entry';
import { forced, sid } from '@/gallery/parts';

import { IconButton } from './icon-button';
import { Panel } from './panel';

export default defineEntry({
  id: 'panel',
  name: 'Panel',
  group: 'Layout',
  status: 'stable',
  file: 'components/panel.tsx',
  board: '05',
  purpose: 'A titled card section, static or collapsible, named as a region.',
  use: ['Groups inside the side panels; a collapsible block (code of an example).'],
  dontUse: ['A floating editor: Floating window.', 'A form group: FormSection.'],
  a11y: ['A named region (aria-labelledby its heading); the collapsible toggle has aria-expanded.'],
  tokens: ['background', 'border', '--mx-space-gutter'],
  decision: {
    choice: 'One panel card for grouped content in panels.',
    why: 'Board 05 floating panels.',
  },
  exports: ['PanelProps', 'Panel'],
  examples: [
    {
      id: 'kinds',
      title: 'Static, with action, collapsible open and closed, toggle focused',
      render: () => (
        // #region kinds
        <div className="grid gap-3 sm:grid-cols-2">
          <Panel title="About" headingLevel={4} {...sid('panel/static')}>
            <p className="text-small text-muted-foreground">Static panel.</p>
          </Panel>
          <Panel
            title="Layers"
            headingLevel={4}
            actions={
              <IconButton aria-label="Add layer" size="sm">
                <Plus />
              </IconButton>
            }
            {...sid('panel/actions')}>
            <p className="text-small text-muted-foreground">Static panel with an action.</p>
          </Panel>
          <Panel title="Legend" headingLevel={4} collapsible {...sid('panel/collapsible-open')}>
            <p className="text-small text-muted-foreground">Collapsible, open.</p>
          </Panel>
          <Panel
            title="Filters"
            headingLevel={4}
            collapsible
            defaultOpen={false}
            {...sid('panel/collapsible-closed')}>
            <p className="text-small text-muted-foreground">Collapsible, closed.</p>
          </Panel>
          <div {...forced('focus-visible')} {...sid('panel/toggle-focus')}>
            <Panel title="Styles" headingLevel={4} collapsible>
              <p className="text-small text-muted-foreground">Collapsible, toggle focused.</p>
            </Panel>
          </div>
        </div>
        // #endregion
      ),
    },
  ],
});
