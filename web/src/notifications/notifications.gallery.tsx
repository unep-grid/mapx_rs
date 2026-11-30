// SPDX-License-Identifier: GPL-3.0-or-later
import { useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import { defineEntry } from '@/gallery/entry';

import { createCenter } from './center';
import { memoryNotes } from './db';
import { NotificationAnnouncer, NotificationPanel } from './NotificationPanel';

function PanelExample() {
  // #region panel
  // The app has one center (notifications/index.ts: notify(), task()); this
  // sample has its own, in memory, so the gallery never writes the history.
  const [center] = useState(() => {
    const c = createCenter({ db: memoryNotes() });
    c.setScope('gallery', null);
    return c;
  });
  const [open, setOpen] = useState(true);
  const id = useId();
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          onClick={() => center.notify({ title: 'View saved', level: 'success' })}>
          Save a view
        </Button>
        <Button
          type="button"
          onClick={() =>
            center.notify({
              title: 'Upload failed',
              description: 'The file is too large.',
              level: 'error',
            })
          }>
          Fail an upload
        </Button>
      </div>
      <div className="relative h-80 max-w-sm">
        <NotificationPanel center={center} id={id} open={open} onOpenChange={setOpen} />
        <NotificationAnnouncer center={center} />
      </div>
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'notifications',
  name: 'Notifications',
  group: 'Feedback',
  status: 'stable',
  file: 'notifications/NotificationPanel.tsx',
  purpose:
    'What happened and what is running, in the bell panel: the one place messages show (there are no toasts).',
  use: [
    'After an action: notify({ title: "View saved", level: "success" }) from notifications/index.ts.',
    'Long work: task() shows progress, then done or failed, and stays in the history.',
    'Server jobs of the project, listed with their state.',
  ],
  dontUse: [
    'An error the user must fix in a form: the field error (FieldError) or a notice in the window.',
    'A question that needs an answer: the modal window.',
    'Toasts: removed; nothing else pops up in a corner.',
  ],
  anatomy: [
    { part: 'bell handle', role: 'The panel handle with the unread count, bottom start corner.' },
    {
      part: 'panel',
      role: 'Newest first, per project; "New" until seen; running jobs show their progress.',
    },
    { part: 'announcer', role: 'Says each note aloud: polite, errors at once (role alert).' },
  ],
  a11y: [
    'NotificationAnnouncer: role status (polite) and role alert for errors, mounted outside inert regions.',
    'The panel opens on a new note (reveal) without taking the focus.',
  ],
  tokens: ['background', 'success, warning, destructive (levels)', 'muted-foreground'],
  decision: {
    choice:
      'One notification center and panel; the action’s words are kept ("Save" → "View saved").',
    why: 'Toasts vanished before they were read and could not be found again; the history and running jobs need one place.',
  },
  exports: [],
  examples: [
    {
      id: 'panel',
      title: 'The panel, with notes sent from the buttons',
      render: () => <PanelExample />,
    },
  ],
});
