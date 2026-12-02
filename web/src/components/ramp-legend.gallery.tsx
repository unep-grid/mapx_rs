// SPDX-License-Identifier: GPL-3.0-or-later
import { defineEntry } from '@/gallery/entry';
import { Row, sid } from '@/gallery/parts';
import { paletteById } from '@/map/palettes';

import { RampLegend } from './ramp-legend';

/** A gradient of a library palette (the app uses the zartigl ramps of the view). */
const gradient = (id: string) => {
  const colors = paletteById(id).colors(7);
  return `linear-gradient(to right, ${colors.join(', ')})`;
};

function Example() {
  // #region ramp
  return (
    <div className="flex max-w-xs flex-col gap-4">
      <Row label="A band over its domain" className="items-stretch">
        <div className="w-full" {...sid('ramp-legend/band')}>
          <RampLegend gradient={gradient('Viridis')} low="0" high="100" label="Legend" />
        </div>
      </Row>
      <Row label="Log scale, faded low end" className="items-stretch">
        <div className="w-full" {...sid('ramp-legend/log')}>
          <RampLegend
            gradient={`linear-gradient(to right, transparent, ${paletteById('OrRd').colors(5).slice(1).join(', ')})`}
            low="1"
            high="10 000"
            note="log"
            label="Legend"
          />
        </div>
      </Row>
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'ramp-legend',
  name: 'Ramp legend',
  group: 'Map grammar',
  status: 'stable',
  file: 'components/ramp-legend.tsx',
  purpose: 'The legend of a continuous raster: its colour ramp and the values at its ends.',
  use: ['Hosted raster views: in the view card, under Legend (ViewSection).'],
  dontUse: [
    'Classes of a vector view: the legend filter (one row per class).',
    'Choosing a palette: Palette picker.',
  ],
  a11y: [
    'A figure: the ramp is decorative, the caption names the legend and gives both ends.',
    'Values use tabular figures; colours are kept in forced-colours mode.',
  ],
  tokens: ['border (ramp outline)', 'muted (checkerboard)', 'muted-foreground (values)'],
  decision: {
    choice: 'One horizontal ramp with its two ends, a checkerboard behind transparent ends.',
    why: 'A raster has no classes: its colours follow the values, and faded ends must show as such.',
  },
  exports: ['RampLegendProps', 'RampLegend'],
  examples: [{ id: 'ramp', title: 'Band and log scale', render: () => <Example /> }],
});
