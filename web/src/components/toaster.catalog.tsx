// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/catalog/entry';
import { sid } from '@/catalog/parts';
import { toast } from '@/lib/toast';

import { Button } from './ui/button';

export default defineEntry({
  id: 'toaster',
  name: 'Toast',
  group: 'Feedback',
  status: 'stable',
  file: 'components/toaster.tsx',
  purpose: 'A short message after an action, in the corner, gone by itself.',
  use: [
    'Saved, created, deleted, failed in the background: "View saved".',
    'An undo right after an action.',
  ],
  dontUse: [
    'An error the user must fix in a form: use the field error or a notice in the window.',
    'Lasting news (an invitation): the notification panel.',
  ],
  a11y: [
    'A live region ("Notifications"): polite, destructive ones assertive.',
    'Swipe or the close button dismisses; an action has an altText.',
  ],
  tokens: ['popover', 'destructive'],
  decision: {
    choice: 'Call toast() from lib/toast; the one Toaster is mounted by the app.',
    why: 'One queue, one place on screen, the same words as the action ("Save" → "Saved").',
  },
  exports: ['Toaster'],
  examples: [
    {
      id: 'live',
      title: 'Show on demand',
      render: () => (
        // #region live
        <div className="flex flex-wrap gap-3" {...sid('toast/trigger')}>
          <Button
            type="button"
            variant="outline"
            onClick={() => toast({ title: 'View saved', description: 'Forest cover, 2020' })}>
            Show toast
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              toast({
                title: 'Layer removed',
                action: {
                  label: 'Undo',
                  altText: 'Undo removing the layer',
                  onClick: () => toast({ title: 'Layer restored' }),
                },
              })
            }>
            Toast with action
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              toast({
                title: 'Upload failed',
                description: 'The file is too large.',
                variant: 'destructive',
              })
            }>
            Destructive toast
          </Button>
        </div>
        // #endregion
      ),
    },
  ],
});
