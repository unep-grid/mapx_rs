// SPDX-License-Identifier: GPL-3.0-or-later
import { X } from 'lucide-react';

import { defineEntry } from '@/gallery/entry';
import { forced, Row, sid, Specimen } from '@/gallery/parts';
import { cn } from '@/lib/utils';

import { IconButton } from '../icon-button';
import { Button, buttonVariants } from '../ui/button';
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  dialogContentClass,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../ui/dialog';
import { Input } from '../ui/input';

/** Takes the dialog out of fixed centring for an in-flow preview. */
const staticDialog = 'relative top-auto left-auto z-0 translate-x-0 translate-y-0 sm:max-w-md';

export default defineEntry({
  id: 'dialog',
  name: 'Dialog (modal window)',
  group: 'Windows',
  status: 'migrating',
  file: 'components/ui/dialog.tsx',
  board: '04',
  purpose: 'A short modal decision: the rest of the app waits until it is answered.',
  use: [
    'Confirm something hard to undo: delete a view, leave a project.',
    'A short form that must finish first: create a view, invite a member, sign in.',
  ],
  dontUse: [
    'Editors and long readings: use the floating window (not modal, several open).',
    'A message that needs no answer: use a notification or a notice.',
  ],
  anatomy: [
    {
      part: 'title bar',
      role: 'Target: the floating window’s title bar (title left, round close).',
    },
    { part: 'body', role: 'Target: WindowBody padding.' },
    {
      part: 'footer',
      role: 'Actions on the left; Cancel first, it has the focus when the action is destructive.',
    },
  ],
  a11y: [
    'Radix Dialog: focus trapped inside, aria-modal, Escape and the close button cancel.',
    'Named by its title; a description is optional (aria-describedby).',
    'Focus goes back to the trigger on close.',
  ],
  tokens: ['background', 'shadow-lg', 'backdrop-blur (overlay)'],
  decision: {
    choice:
      'Target: a ModalWindow shell built from the floating window’s parts (same header, body, footer, round close, Button actions), on Radix Dialog for the focus trap. DialogHeader, DialogBody, DialogFooter, the 24 px close and the pill roundButtonClass are removed; each dialog stops restyling its header (text-start, text-title…).',
    why: '15 dialogs each dressed the header and footer their own way and did not match the windows.',
  },
  exports: [
    'Dialog',
    'DialogTrigger',
    'DialogPortal',
    'DialogClose',
    'dialogOverlayClass',
    'DialogOverlay',
    'dialogContentClass',
    'DialogContent',
    'DialogHeader',
    'DialogFooter',
    'DialogTitle',
    'DialogBody',
    'DialogDescription',
  ],
  examples: [
    {
      id: 'live',
      title: 'Open on demand',
      render: () => (
        // #region live
        <Dialog>
          <DialogTrigger asChild>
            <Button type="button" variant="outline" {...sid('dialog/trigger')}>
              Open dialog
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Share view</DialogTitle>
              <DialogDescription>Anyone with the link can open this view.</DialogDescription>
            </DialogHeader>
            <DialogBody>
              <Input aria-label="Link" readOnly defaultValue="https://app.mapx.org/view/abc" />
              <ul className="flex list-disc flex-col gap-1 ps-5">
                <li>The link opens MapX at this view, in its project.</li>
                <li>People without access to the project see the view only if it is public.</li>
                <li>The map position and the active views are kept in the link.</li>
                <li>Links stay valid when the view is edited; deleted views open the project.</li>
                <li>Share links of story maps open the story at its first step.</li>
              </ul>
            </DialogBody>
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline">
                  Cancel
                </Button>
              </DialogClose>
              <DialogClose asChild>
                <Button type="button">Copy link</Button>
              </DialogClose>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        // #endregion
      ),
    },
    {
      id: 'static',
      title: 'Open (static preview, without scrim; close focused in the second)',
      render: () => (
        // #region static
        <Row label="Open, close focused">
          <Specimen>
            {(['open', 'close-focus'] as const).map((state) => (
              <div
                key={state}
                className={cn(dialogContentClass, staticDialog)}
                {...sid(`dialog/${state}`)}>
                <div className="flex flex-col gap-1 border-b border-input px-10 py-2.5 text-center">
                  <p className="text-body">Share view</p>
                  <p className="text-small text-muted-foreground">
                    Anyone with the link can open this view.
                  </p>
                </div>
                <div className="px-4 py-3 text-small">The link opens the map at this view.</div>
                <div className="flex justify-start gap-2 border-t border-input px-3 py-2">
                  <span className={buttonVariants()}>Cancel</span>
                  <span className={buttonVariants({ variant: 'primary' })}>Copy link</span>
                </div>
                <IconButton
                  aria-label="Close"
                  className="absolute top-2.5 end-2.5"
                  {...forced(state === 'close-focus' ? 'focus-visible' : undefined)}>
                  <X aria-hidden="true" className="size-4" />
                </IconButton>
              </div>
            ))}
          </Specimen>
        </Row>
        // #endregion
      ),
    },
  ],
});
