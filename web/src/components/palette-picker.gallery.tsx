// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { Row, sid } from '@/gallery/parts';
import { DEFAULT_PALETTE, PALETTES } from '@/map/palettes';

import { PalettePicker, PaletteStrip } from './palette-picker';

const GROUPS = { sequential: 'Sequential', diverging: 'Diverging', qualitative: 'Qualitative' };

function Example() {
  // #region picker
  const [palette, setPalette] = useState(DEFAULT_PALETTE);
  const options = PALETTES.map((p) => ({
    id: p.id,
    name: p.id,
    colors: p.colors(9),
    group: GROUPS[p.kind],
  }));
  return (
    <div className="flex max-w-sm flex-col gap-4">
      <Row label="Palettes, grouped" className="items-stretch">
        <div className="w-full" {...sid('palette-picker/list')}>
          <PalettePicker
            aria-label="Palette"
            value={palette}
            onChange={setPalette}
            palettes={options}
          />
        </div>
      </Row>
      <Row label="Strip alone">
        <PaletteStrip
          colors={options.find((o) => o.id === palette)?.colors ?? []}
          className="w-48"
        />
      </Row>
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'palette-picker',
  name: 'Palette picker',
  group: 'Forms',
  status: 'stable',
  file: 'components/palette-picker.tsx',
  purpose: 'One colour palette among many, each shown as its ramp.',
  use: ['Auto style: the palette of the classes.'],
  dontUse: ['A single colour: Colour field.'],
  a11y: [
    'A labelled radio group: arrow keys move and choose; each radio is named by the palette and its group.',
    'The ramp is decorative: the name carries the choice.',
  ],
  tokens: [
    'input (border)',
    'accent (hover, chosen)',
    'ring (chosen, focus)',
    'muted-foreground (groups)',
  ],
  decision: {
    choice: 'The legacy list of ColorBrewer palettes and their ramps, in a scrolling radio group.',
    why: 'Choosing by the look of the ramp is faster than by name.',
  },
  exports: ['PaletteOption', 'PalettePickerProps', 'PaletteStrip', 'PalettePicker'],
  examples: [{ id: 'picker', title: 'Palettes and a strip', render: () => <Example /> }],
});
