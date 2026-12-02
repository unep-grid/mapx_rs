// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/gallery/entry';
import { Row, sid } from '@/gallery/parts';
import { paletteById } from '@/map/palettes';

import { Histogram } from './histogram';

/** A made-up band: two humps over 0–100. */
const COUNTS = Array.from({ length: 64 }, (_, i) => {
  const hump = (c: number, w: number, h: number) => h * Math.exp(-(((i - c) / w) ** 2));
  return Math.round(hump(18, 6, 900) + hump(44, 10, 400) + 5);
});

/** Stops of a library palette over a domain. */
const stopsOf = (id: string, low: number, high: number) => {
  const colors = paletteById(id).colors(7);
  return colors.map((color, i) => ({
    value: low + ((high - low) * i) / (colors.length - 1),
    color,
  }));
};

function Example() {
  // #region domain
  return (
    <div className="flex max-w-sm flex-col gap-4">
      <Row label="Painted over its domain" className="items-stretch">
        <div className="w-full" {...sid('histogram/domain')}>
          <Histogram
            counts={COUNTS}
            min={0}
            max={100}
            domain={[10, 80]}
            stops={stopsOf('Viridis', 10, 80)}
            label="Values of band 1"
          />
        </div>
      </Row>
      <Row label="Counts only" className="items-stretch">
        <div className="w-full" {...sid('histogram/plain')}>
          <Histogram counts={COUNTS} min={0} max={100} label="Values of band 1" />
        </div>
      </Row>
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'histogram',
  name: 'Histogram',
  group: 'Forms',
  status: 'stable',
  file: 'components/histogram.tsx',
  purpose: 'How the values of a band spread, painted in the colours the map gives them.',
  use: ['Raster style: under the domain (lowest and highest value) of a band.'],
  dontUse: [
    'A chart of a dashboard or a table: the charts of dashboards.',
    'Classes of a vector attribute: the legend and Auto style.',
  ],
  a11y: [
    'An image named by what it counts; the numbers it shows are in the fields beside it.',
    'Colours are kept in forced-colours mode (they are the data).',
  ],
  tokens: ['muted-foreground (unpainted bars)', 'foreground (domain marks)', 'border (baseline)'],
  decision: {
    choice: 'Bars in the colour of their values (clamped past the domain), square-root heights.',
    why: 'The domain is chosen by eye against the data: the colours show what each range becomes, the square root keeps thin tails visible beside a peak.',
  },
  exports: ['HistogramStop', 'HistogramProps', 'Histogram'],
  examples: [{ id: 'domain', title: 'Painted, and plain', render: () => <Example /> }],
});
