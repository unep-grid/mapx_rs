// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/catalog/entry';
import { forced, Row, sid, Specimen } from '@/catalog/parts';

import { Tabs, TabsContent, TabsList, TabsTrigger, tabsTriggerClass } from '../ui/tabs';

export default defineEntry({
  id: 'tabs',
  name: 'Tabs',
  group: 'Layout',
  status: 'stable',
  file: 'components/ui/tabs.tsx',
  board: '04, 05',
  purpose: 'Switch between panels of the same place: Project’s views, Toolbox, Catalog.',
  use: ['The main panel tabs; sections of a large window when they are peers.'],
  dontUse: ['Steps of a process: show the steps.', 'Two or three settings: show them all.'],
  a11y: ['Radix Tabs: tablist, arrow keys move, Home/End, the panel is labelled by its tab.'],
  tokens: ['muted (list)', 'background (selected)', 'ring (focus)'],
  decision: {
    choice: 'One tab look, the side panel’s (board 04).',
    why: 'Tabs are rare in MapX; one look keeps them recognisable.',
  },
  exports: ['Tabs', 'TabsList', 'tabsTriggerClass', 'TabsTrigger', 'TabsContent'],
  examples: [
    {
      id: 'live',
      title: 'Selected, rest, disabled (arrow keys move), panel',
      render: () => (
        // #region live
        <Tabs defaultValue="layers" className="w-full max-w-sm">
          <TabsList aria-label="Panels">
            <TabsTrigger value="layers" {...sid('tabs/selected')}>
              Layers
            </TabsTrigger>
            <TabsTrigger value="tools" {...sid('tabs/rest')}>
              Tools
            </TabsTrigger>
            <TabsTrigger value="off" disabled {...sid('tabs/disabled')}>
              Off
            </TabsTrigger>
          </TabsList>
          <TabsContent value="layers" className="text-small" {...sid('tabs/panel')}>
            Layer list
          </TabsContent>
          <TabsContent value="tools" className="text-small">
            Tool list
          </TabsContent>
        </Tabs>
        // #endregion
      ),
    },
    {
      id: 'static',
      title: 'Hover, focus (static)',
      render: () => (
        // #region static
        <Row label="Hover, focus">
          <Specimen>
            <div className="inline-flex h-9 items-center rounded-lg bg-muted p-0.75 text-muted-foreground">
              <span className={tabsTriggerClass} {...forced('hover')} {...sid('tabs/hover')}>
                Hover
              </span>
              <span
                className={tabsTriggerClass}
                {...forced('focus-visible')}
                {...sid('tabs/focus')}>
                Focus
              </span>
            </div>
          </Specimen>
        </Row>
        // #endregion
      ),
    },
  ],
});
