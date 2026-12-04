// SPDX-License-Identifier: GPL-3.0-or-later
import { useId, useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { forced, Row, sid } from '@/gallery/parts';

import { Splitter } from './splitter';

type State = 'rest' | 'hover' | 'active' | 'focus' | 'min' | 'max';

/** A pane and its splitter; arrow keys and drag resize the live samples. */
function SplitterSample({ state }: { state: State }) {
  const pane = useId();
  const [width, setWidth] = useState(state === 'min' ? 96 : state === 'max' ? 192 : 144);
  const force =
    state === 'hover'
      ? 'hover'
      : state === 'active'
        ? 'active'
        : state === 'focus'
          ? 'focus-visible'
          : undefined;
  return (
    <div className="flex h-24 items-stretch rounded-lg border bg-muted p-1">
      <div
        id={pane}
        style={{ width }}
        className="rounded-md border bg-background p-2 text-meta text-muted-foreground">
        {state}
      </div>
      <Splitter
        aria-label={`Resize ${state} pane`}
        controls={pane}
        side="start"
        min={96}
        max={192}
        step={8}
        value={width}
        onValueChange={setWidth}
        {...forced(force)}
        {...sid(`splitter/${state}`)}
      />
    </div>
  );
}

export default defineEntry({
  id: 'splitter',
  name: 'Splitter',
  group: 'Layout',
  status: 'stable',
  file: 'components/splitter.tsx',
  board: '04 (panel 470 px, resizable)',
  purpose: 'Resize a pane: drag, arrow keys, or the narrower and wider buttons.',
  use: ['The side panel width; split panes inside a window.'],
  dontUse: ['Resizing a floating window: its corner grip.'],
  a11y: [
    'WAI-ARIA window splitter: role separator with aria-valuenow; arrows, Home/End; follows RTL.',
    'The step buttons shown on a tap (steps) are deprecated: see Splitter step buttons.',
  ],
  tokens: ['border', 'ring (focus)'],
  decision: {
    choice: 'Every resizable pane uses Splitter and offers its buttons.',
    why: 'Dragging alone excludes some users.',
  },
  exports: ['SplitterProps', 'Splitter'],
  examples: [
    {
      id: 'states',
      title: 'Rest, hover, active, focus, at minimum, at maximum',
      render: () => (
        // #region states
        <Row label="States">
          {(['rest', 'hover', 'active', 'focus', 'min', 'max'] as const).map((state) => (
            <SplitterSample key={state} state={state} />
          ))}
        </Row>
        // #endregion
      ),
    },
  ],
});
