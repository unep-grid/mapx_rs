// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { Specimen } from '@/gallery/parts';

import { FloatingWindow, WindowBody } from './floating-window';
import { TextField } from './form-fields';
import { Button } from './ui/button';

function WindowExample() {
  // #region live
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('Forest cover 2020');
  return (
    <>
      <Button type="button" onClick={() => setOpen(true)}>
        Open a window
      </Button>
      {open && (
        <FloatingWindow
          title={
            <>
              Edit view : <span className="text-muted-foreground">{title}</span>
            </>
          }
          onClose={() => setOpen(false)}
          initial={{ x: 360, y: 120, width: 460, height: 420 }}
          footer={
            <>
              <Button type="button" onClick={() => setOpen(false)}>
                Close
              </Button>
              <Button type="button">Save</Button>
            </>
          }>
          <WindowBody className="gap-5">
            <TextField label="View title (English)" value={title} onChange={setTitle} />
            <TextField label="View abstract (English)" value="" onChange={() => {}} />
          </WindowBody>
        </FloatingWindow>
      )}
    </>
  );
  // #endregion
}

export default defineEntry({
  id: 'floating-window',
  name: 'Floating window',
  group: 'Windows',
  status: 'migrating',
  file: 'components/floating-window.tsx',
  board: '04 (modal grammar), legacy mx-window',
  purpose:
    'The window every editor and large reading opens in: over the map, not modal, moved, sized, laid out.',
  use: [
    'Editors: view, style, code, story, dashboard.',
    'Large readings beside the map: attribute tables, metadata, the upload manager, users.',
    'Anything that needs more room than the view card, or stays open while the map is used.',
  ],
  dontUse: [
    'A short decision that blocks until answered (confirm a delete, create a view): use the modal window.',
    'Reading UI of a view (legend, description, settings): it goes in the view card.',
    'A menu or a hint: use Dropdown menu, Popover or Tooltip.',
  ],
  anatomy: [
    {
      part: 'title bar',
      role: '52 px. Title on the left (muted aside: the item), layout buttons, close apart. Drag to move; arrow keys move.',
    },
    {
      part: 'layout buttons',
      role: 'Left half, right half, maximize (expand / compact): toggles; pressed again, back to the place before.',
    },
    {
      part: 'body (WindowBody)',
      role: 'The one padding (24 × 20 px), scrolls; flush for tables and code, fixed when parts scroll themselves.',
    },
    {
      part: 'footer',
      role: 'Actions on the left (Button), a status line, the resize grip in the corner.',
    },
  ],
  a11y: [
    'role="dialog", aria-modal="false", named by its title.',
    'Focus moves in on open and back to the opener on close; Escape closes.',
    'Title bar and grip are buttons: arrow keys move and size (Shift: 50 px).',
    'Single pointer alternative to dragging (WCAG 2.5.7): the layout buttons place and size the window.',
    'Windows are independent: the one used comes to the front; the same item opened again focuses its window.',
  ],
  tokens: ['background (surface, radius 10, shadow)', 'border-border (bars)', 'z-30…z-49 (stack)'],
  decision: {
    choice:
      'One window module for the app. Target: shared parts (frame, header, body, footer) used by two shells, floating and modal, so a dialog and a window cannot look different. The step-arrow bar is removed: the layout buttons are the pointer alternative.',
    why: 'Three window designs grew side by side (floating window, Radix dialog, roles matrix). The step arrows appeared on any click of the title bar and puzzled users.',
  },
  exports: ['FloatingWindowProps', 'FloatingWindow', 'WindowBody'],
  examples: [
    {
      id: 'live',
      title: 'A view editor window',
      note: 'Open it, drag it, snap it to a half, maximize it, resize it from the corner.',
      render: () => <WindowExample />,
    },
    {
      id: 'static',
      title: 'Parts (static)',
      render: () => (
        // #region static
        <Specimen>
          <div className="flex w-96 flex-col overflow-hidden rounded-lg bg-background shadow-sm">
            <div className="flex min-h-13 items-center gap-1.5 border-b border-border ps-4 pe-2.5">
              <p className="min-w-0 flex-1 truncate text-body">
                Edit view : <span className="text-muted-foreground">Forest cover 2020</span>
              </p>
            </div>
            <div className="px-6 py-5 text-small text-muted-foreground">Body: 24 × 20 px.</div>
            <div className="flex min-h-13 items-center gap-2 border-t border-border px-4 py-2">
              <Button type="button" tabIndex={-1}>
                Close
              </Button>
              <Button type="button" tabIndex={-1}>
                Save
              </Button>
            </div>
          </div>
        </Specimen>
        // #endregion
      ),
    },
  ],
});
