// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/gallery/entry';
import { forced, Row, sid } from '@/gallery/parts';

import { panelIcons } from './icons';
import { ListButton, ListGroup } from './list-button';

export default defineEntry({
  id: 'list-button',
  name: 'List button',
  group: 'Map grammar',
  status: 'stable',
  file: 'components/list-button.tsx',
  board: '04 (Toolbox)',
  purpose: 'A full-width row, label first and icon last, in a titled group: the Toolbox grammar.',
  use: [
    'Tools and utilities in lists; navigation lists (this gallery).',
    'A tool not available here: reason ("Soon", "Admins").',
  ],
  dontUse: ['A single action in a form or footer: Button.'],
  a11y: [
    'A button named by its label; an unavailable one stays focusable (aria-disabled) and is named by its label then its reason ("Manage users Admins": label in name, WCAG 2.5.3).',
    'aria-current marks the current item of a navigation list.',
  ],
  tokens: ['border-input', 'background', 'accent (hover)', 'surface-faded (group)'],
  decision: {
    choice: 'Unavailable tools are listed with a reason, never hidden.',
    why: 'Everyone learns where a tool lives and who may use it (Toolbox lists every legacy tool).',
  },
  exports: ['ListButtonProps', 'ListButton', 'ListLinkProps', 'ListLink', 'ListGroup'],
  examples: [
    {
      id: 'states',
      title: 'Rest, hover, focus, disabled, unavailable with a reason, group',
      render: () => (
        // #region states
        <Row label="States" className="max-w-md flex-col items-stretch">
          <ListButton icon={panelIcons.urlMirror} {...sid('list-button/rest')}>
            URL Mirror helper
          </ListButton>
          <ListButton
            icon={panelIcons.clearCache}
            {...forced('hover')}
            {...sid('list-button/hover')}>
            Clear cached data
          </ListButton>
          <ListButton
            icon={panelIcons.resetPanels}
            {...forced('focus-visible')}
            {...sid('list-button/focus')}>
            Reset default panel sizes
          </ListButton>
          <ListButton icon={panelIcons.apiKey} disabled {...sid('list-button/disabled')}>
            Get search API key and configuration
          </ListButton>
          <ListButton icon={panelIcons.apiKey} reason="Admins">
            Manage users
          </ListButton>
          <div {...sid('list-button/group')}>
            <ListGroup title="Utilities">
              <ListButton icon={panelIcons.urlMirror}>URL Mirror helper</ListButton>
              <ListButton icon={panelIcons.clearCache}>Clear cached data</ListButton>
            </ListGroup>
          </div>
        </Row>
        // #endregion
      ),
    },
  ],
});
