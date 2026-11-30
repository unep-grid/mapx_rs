// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';

import { FloatingWindow, WindowBody } from './floating-window';
import { Button } from './ui/button';

function StackExample() {
  // #region stack
  const [open, setOpen] = useState<string[]>([]);
  const toggle = (name: string) =>
    setOpen((o) => (o.includes(name) ? o.filter((x) => x !== name) : [...o, name]));
  return (
    <>
      <div className="flex gap-2">
        {['Attribute table', 'Metadata', 'Style editor'].map((name) => (
          <Button key={name} type="button" onClick={() => toggle(name)}>
            {open.includes(name) ? `Close ${name}` : `Open ${name}`}
          </Button>
        ))}
      </div>
      {open.map((name) => (
        <FloatingWindow
          key={name}
          title={name}
          onClose={() => toggle(name)}
          initial={{ x: 380, y: 140, width: 420, height: 280 }}>
          <WindowBody className="text-small text-muted-foreground">
            Click or focus a window: it comes to the front.
          </WindowBody>
        </FloatingWindow>
      ))}
    </>
  );
  // #endregion
}

export default defineEntry({
  id: 'window-stack',
  name: 'Window stack',
  group: 'Windows',
  status: 'stable',
  file: 'components/window-stack.ts',
  purpose:
    'The order of the open floating windows: the one used comes to the front, new ones cascade.',
  use: ['Inside the floating window only (useWindowLayer); features never set a window z-index.'],
  dontUse: ['Menus, popovers, tooltips: they draw above every window (z-50).'],
  a11y: [
    'Pointer down or focus inside a window raises it: keyboard users get the same order as pointer users.',
  ],
  tokens: ['z-30 … z-49'],
  decision: {
    choice:
      'Independent windows, as in a desktop app; the same item opened again focuses its window.',
    why: 'Legacy had one modal at a time (a Shiny limit); editors and tables are used side by side.',
  },
  exports: ['CASCADE_STEP', 'raiseWindow', 'removeWindow', 'windowOrder', 'useWindowLayer'],
  examples: [{ id: 'stack', title: 'Three windows open at once', render: () => <StackExample /> }],
});
