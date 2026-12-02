// SPDX-License-Identifier: GPL-3.0-or-later
import { useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { Row, sid } from '@/gallery/parts';
import { SWATCH_ROWS } from '@/map/palettes';

import { ColourField, type ColourValue } from './colour-field';

function Example() {
  // #region variants
  const [fill, setFill] = useState<ColourValue>({
    color: SWATCH_ROWS[0]?.[1] ?? '',
    opacity: 0.7,
  });
  const [line, setLine] = useState<ColourValue>({ color: SWATCH_ROWS[2]?.[8] ?? '' });
  return (
    <div className="flex flex-col gap-4">
      <Row label="Swatch (dense rows)">
        <span {...sid('colour-field/swatch')}>
          <ColourField
            label="Colour of rule 1"
            value={fill}
            onChange={setFill}
            swatches={SWATCH_ROWS}
          />
        </span>
      </Row>
      <Row label="Field, with opacity">
        <ColourField
          variant="field"
          label="Fill"
          value={fill}
          onChange={setFill}
          swatches={SWATCH_ROWS}
        />
      </Row>
      <Row label="Field, colour only">
        <ColourField variant="field" label="Outline" value={line} onChange={setLine} />
      </Row>
      <Row label="Disabled">
        <ColourField label="Disabled" value={line} onChange={() => {}} disabled />
      </Row>
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'colour-field',
  name: 'Colour field',
  group: 'Forms',
  status: 'stable',
  file: 'components/colour-field.tsx',
  purpose:
    'A map data colour and its opacity, picked from palettes, typed, or from the system picker.',
  use: ['Style editors: rule colours, missing values, outlines.'],
  dontUse: ['Interface colours: they come from the eight MapX themes, never picked.'],
  anatomy: [
    { part: 'Swatch', role: 'The colour, its right half at the opacity.' },
    { part: 'Popover', role: 'Palette swatches, hex value, system picker, opacity slider.' },
  ],
  variants: [
    { name: 'swatch', when: 'Dense rows (one rule per line).' },
    { name: 'field', when: 'A form: the hex and the opacity are read beside the swatch.' },
  ],
  a11y: [
    'The trigger is named by its label, colour and opacity ("Colour of rule 1", then the hex and "70 %").',
    'Swatches are buttons named by their hex, the chosen one aria-pressed; the hex field is invalid until it reads a colour.',
    'The opacity slider is named; the system picker is an alternative, not the only way.',
  ],
  tokens: ['input (borders)', 'accent (hover)', 'ring (focus)', 'foreground (chosen swatch)'],
  decision: {
    choice: 'Swatches from the cartographic palettes first, then hex and the system picker.',
    why: 'Most map colours come from a palette; one popover replaces the colour, hex and opacity columns of the legacy rule table.',
  },
  exports: ['hex6', 'ColourValue', 'ColourFieldProps', 'ColourField'],
  examples: [
    { id: 'variants', title: 'Swatch, field, colour only, disabled', render: () => <Example /> },
  ],
});
