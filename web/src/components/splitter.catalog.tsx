// SPDX-License-Identifier: GPL-3.0-or-later
import { useId, useState } from 'react';

import { defineEntry } from '@/catalog/entry';
import { forced, Row, sid } from '@/catalog/parts';

import { Splitter, SplitterButtons } from './splitter';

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
        className="rounded-md border bg-card p-2 text-meta text-muted-foreground">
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

function ButtonsSample({ atMax }: { atMax: boolean }) {
  // #region buttons
  const pane = useId();
  const [width, setWidth] = useState(atMax ? 192 : 144);
  return (
    <div
      className="flex items-center gap-2 rounded-lg border bg-muted p-1"
      {...sid(atMax ? 'splitter/buttons-at-max' : 'splitter/buttons')}>
      <div
        id={pane}
        style={{ width }}
        className="rounded-md border bg-card p-2 text-meta text-muted-foreground">
        {width} px
      </div>
      <SplitterButtons
        controls={pane}
        value={width}
        min={96}
        max={192}
        step={24}
        onValueChange={setWidth}
        narrowerLabel={atMax ? 'Make maximum pane narrower' : 'Make pane narrower'}
        widerLabel={atMax ? 'Make maximum pane wider' : 'Make pane wider'}
      />
    </div>
  );
  // #endregion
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
    'SplitterButtons: the single-pointer alternative to dragging (WCAG 2.5.7).',
  ],
  tokens: ['border', 'ring (focus)'],
  decision: {
    choice: 'Every resizable pane uses Splitter and offers its buttons.',
    why: 'Dragging alone excludes some users.',
  },
  exports: ['SplitterProps', 'Splitter', 'SplitterButtonsProps', 'SplitterButtons'],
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
    {
      id: 'buttons',
      title: 'Narrower and wider buttons; wider disabled at maximum',
      render: () => (
        <Row label="Buttons">
          <ButtonsSample atMax={false} />
          <ButtonsSample atMax />
        </Row>
      ),
    },
  ],
});
