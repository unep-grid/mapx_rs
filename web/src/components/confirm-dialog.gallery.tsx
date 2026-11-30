// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { sid } from '@/gallery/parts';

import { ConfirmDialog } from './confirm-dialog';
import { Button } from './ui/button';

function Sample() {
  const [open, setOpen] = useState(false);
  return (
    <div {...sid('confirm-dialog/sample')}>
      <Button type="button" variant="destructive" onClick={() => setOpen(true)}>
        Close with unsaved changes
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Unsaved changes"
        description="Your changes have not been saved. Closing this window will discard them."
        cancelLabel="Keep editing"
        confirmLabel="Close without saving"
        destructive
        onConfirm={() => setOpen(false)}
      />
    </div>
  );
}

export default defineEntry({
  id: 'confirm-dialog',
  name: 'Confirm dialog',
  group: 'Windows',
  status: 'stable',
  file: 'components/confirm-dialog.tsx',
  purpose: 'Clean modal confirmation for destructive actions or discarding unsaved changes.',
  use: [
    'Unsaved-changes guards on editor windows (ViewEditor, ViewCodeEditor).',
    'Destructive confirmations (deleting a user, removing a resource).',
  ],
  dontUse: [
    'Multi-field forms: use Dialog directly.',
    'Non-blocking status messages: use notify().',
  ],
  a11y: [
    'Focuses the safe Cancel action first when destructive is true.',
    'Escape closes without confirming unless busy.',
  ],
  tokens: ['background', 'destructive', 'ring (focus)'],
  decision: {
    choice: 'All confirmations open as a clean ConfirmDialog modal instead of inline banners.',
    why: 'Inline banners shifted editor forms and created visual inconsistency across windows.',
  },
  exports: ['ConfirmDialogProps', 'ConfirmDialog'],
  examples: [
    {
      id: 'sample',
      title: 'Destructive confirmation modal',
      render: () => <Sample />,
    },
  ],
});
