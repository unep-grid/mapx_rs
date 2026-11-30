// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/gallery/entry';
import { Specimen } from '@/gallery/parts';

import { DiscardBar } from './discard-bar';

export default defineEntry({
  id: 'discard-bar',
  name: 'Discard bar',
  group: 'Feedback',
  status: 'stable',
  file: 'components/discard-bar.tsx',
  purpose:
    'Asks before an editor window with unsaved changes closes: keep editing or close without saving.',
  use: ['Every editor window, whatever the way out (Close, title bar, Escape).'],
  dontUse: ['Confirming a delete: use the modal window with a destructive action.'],
  a11y: [
    'role alertdialog, named by its text; "Keep editing" has the focus.',
    'Escape keeps editing (it does not close the window).',
  ],
  tokens: ['destructive (border)', 'background'],
  decision: {
    choice: 'Inline in the window body, not a second modal.',
    why: 'The window stays visible and the choice sits where the changes are.',
  },
  exports: ['DiscardBar'],
  examples: [
    {
      id: 'bar',
      title: 'In an editor window (static: it takes the focus when shown)',
      render: () => (
        // #region bar
        <Specimen className="max-w-lg">
          <DiscardBar onKeep={() => {}} onDiscard={() => {}} />
        </Specimen>
        // #endregion
      ),
    },
  ],
});
