// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { Row, sid } from '@/gallery/parts';

import { DepthScale } from './depth-scale';

const LEVELS = [-0.49, -15.81, -77.85, -380.21, -1941.89, -5727.92];

function Example() {
  // #region levels
  const [index, setIndex] = useState(0);
  const format = (v: number) => `${v.toLocaleString('en', { maximumFractionDigits: 1 })} m`;
  return (
    <Row label="Ocean levels" className="items-stretch">
      <div className="flex h-60 w-40 flex-col gap-2" {...sid('depth-scale/levels')}>
        <p className="text-title tabular-nums">{format(LEVELS[index] ?? 0)}</p>
        <DepthScale
          className="flex-1"
          values={LEVELS}
          index={index}
          onIndexChange={setIndex}
          format={format}
          label="Depth shown"
        />
      </div>
    </Row>
  );
  // #endregion
}

const RAIL = [
  -0.5, -1.5, -2.6, -3.8, -5.1, -6.4, -7.9, -9.6, -11.4, -13.5, -15.8, -18.5, -21.6, -25.2, -29.4,
  -34.4, -40.3, -47.4, -55.8, -65.8, -77.9, -92.3, -109.7, -130.7, -155.9, -186.1, -222.5, -266,
  -318, -380.2, -453.9, -541.1, -643.6,
];

function Rail() {
  // #region ends
  const [index, setIndex] = useState(10);
  const format = (v: number) => `${Math.round(-v).toLocaleString('en')} m`;
  return (
    <Row label="A rail beside a chart" className="items-stretch">
      <div className="flex h-48 w-24" {...sid('depth-scale/ends')}>
        <DepthScale
          ends
          className="min-h-0 flex-1"
          values={RAIL}
          index={index}
          onIndexChange={setIndex}
          format={format}
          label="Depth shown"
        />
      </div>
    </Row>
  );
  // #endregion
}

export default defineEntry({
  id: 'depth-scale',
  name: 'Depth scale',
  group: 'Map grammar',
  status: 'stable',
  file: 'components/depth-scale.tsx',
  purpose: 'Choose a level of a depth axis, the surface at the top.',
  use: ['The depth rail of the 4D cube widget (ends), beside its chart over time.'],
  dontUse: ['A number of a form: SliderField.'],
  a11y: [
    'A vertical slider named by what it chooses; its value reads as the depth with its unit.',
    'Arrow down goes deeper; Page Up / Page Down a tenth, Home / End to the ends.',
  ],
  tokens: ['muted-foreground (levels)', 'foreground (level shown)', 'primary (thumb, range)'],
  decision: {
    choice: 'Levels evenly spaced, named beside the track (every few past twelve).',
    why: 'Levels thicken with depth: a metric scale would crush the surface ones together.',
  },
  exports: ['DepthScaleProps', 'DepthScale'],
  examples: [
    { id: 'levels', title: 'Ocean levels', render: () => <Example /> },
    { id: 'ends', title: 'Ticks, ends named', render: () => <Rail /> },
  ],
});
