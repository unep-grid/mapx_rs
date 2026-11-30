// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { cn } from '@/lib/utils';

import { type WindowLayout, WindowLayoutButtons } from './floating-window';

/** Where the window sits on a small picture of the screen, per layout. */
const PLACE: Record<WindowLayout, string> = {
  free: 'start-[30%] top-[20%] h-[55%] w-[40%]',
  left: 'start-[3%] top-[5%] h-[90%] w-[45.5%]',
  right: 'end-[3%] top-[5%] h-[90%] w-[45.5%]',
  max: 'start-[3%] top-[5%] h-[90%] w-[94%]',
};

function LayoutExample() {
  // #region layout
  const [layout, setLayout] = useState<WindowLayout>('free');
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-1.5">
        <WindowLayoutButtons
          layout={layout}
          onToggle={(next) => setLayout((l) => (l === next ? 'free' : next))}
        />
      </div>
      <div
        aria-hidden="true"
        className="relative aspect-[16/9] w-full max-w-md rounded-md border border-input bg-muted">
        <div
          className={cn(
            'absolute rounded-md border border-ring bg-background transition-all',
            PLACE[layout],
          )}
        />
      </div>
      <p role="status" className="text-small text-muted-foreground">
        Layout: {layout}
      </p>
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'window-layout',
  name: 'Window layout tools',
  group: 'Windows',
  status: 'stable',
  file: 'components/floating-window.tsx',
  board: 'legacy mx-window (snap left, snap right)',
  purpose:
    'The title-bar tools that place a window: left half, right half, maximize (expand / compact).',
  use: [
    'In the title bar of every floating window, before close (FloatingWindow draws them).',
    'Side by side work: an editor on one half, a table on the other, the map between them hidden.',
  ],
  dontUse: [
    'In a modal window: it is centred and short, it has no layout.',
    'Anywhere else: they act on their window only.',
  ],
  anatomy: [
    { part: 'left half', role: 'The left half of the screen, full height, 15 px margins.' },
    { part: 'right half', role: 'The right half; the two halves never overlap.' },
    { part: 'maximize', role: 'The whole screen (expand); its icon turns to compact when on.' },
  ],
  a11y: [
    'Three toggles (aria-pressed), named; one at most is pressed.',
    'They are the single-pointer way to place and size a window (WCAG 2.5.7).',
    'Moved or sized by hand, the window is free again: no button pressed.',
  ],
  tokens: ['border-faded', 'ring (pressed)', 'accent (hover, pressed)'],
  decision: {
    choice:
      'Three toggles in every window title bar; pressed again, the window goes back to the place it had before any layout. A laid-out window keeps its half when the screen is resized.',
    why: 'Legacy mx-window had snap left and right; editors (style, code, story) need half or full screen next to the map.',
  },
  exports: ['WindowLayout', 'WindowLayoutButtons'],
  examples: [
    { id: 'layout', title: 'The three tools on a small screen', render: () => <LayoutExample /> },
  ],
});
