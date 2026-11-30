// SPDX-License-Identifier: GPL-3.0-or-later
import { useId, useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { Row, sid } from '@/gallery/parts';

import { SplitterButtons } from './splitter';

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
  id: 'splitter-buttons',
  name: 'Splitter step buttons',
  group: 'Layout',
  status: 'deprecated',
  file: 'components/splitter.tsx',
  purpose: 'Narrower and wider buttons shown when the panel splitter is tapped.',
  use: ['Nothing new: only the main panel splitter shows them today (steps).'],
  dontUse: ['Any new screen: no board defines them.'],
  a11y: ['They were the single-pointer alternative to dragging the panel width (WCAG 2.5.7).'],
  decision: {
    choice:
      'Deprecated: not in the boards, they appear on a tap and surprise (as the window step arrows did). Open question in TODO.md: the single-pointer way to size the side panel; default: a panel width choice in the Toolbox next to "Reset default panel sizes", then these buttons go.',
    why: 'User, 2026-11-30: the narrower and wider buttons were never defined.',
  },
  exports: ['SplitterButtonsProps', 'SplitterButtons'],
  examples: [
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
