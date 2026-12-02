// SPDX-License-Identifier: GPL-3.0-or-later
import { useEffect, useState } from 'react';

import { defineEntry } from '@/gallery/entry';
import { Row, sid } from '@/gallery/parts';
import { assetBase } from '@/map/config';
import { loadSpriteIndex, symbolOptions } from '@/map/style-draft';

import { type SymbolOption, SymbolPicker } from './symbol-picker';

function useSymbols(): SymbolOption[] {
  const [symbols, setSymbols] = useState<SymbolOption[]>([]);
  useEffect(() => {
    const base = assetBase(import.meta.env, window.location.origin);
    let alive = true;
    void loadSpriteIndex(base).then((list) => {
      if (alive)
        setSymbols(
          symbolOptions(
            list.filter((s) => s.group === 'maki'),
            'point',
            base,
          ),
        );
    });
    return () => {
      alive = false;
    };
  }, []);
  return symbols;
}

function Example() {
  // #region picker
  const symbols = useSymbols();
  const [symbol, setSymbol] = useState('');
  return (
    <div className="flex flex-col gap-4">
      <Row label="MapX sprites (points), none chosen at first">
        <span {...sid('symbol-picker/rest')}>
          <SymbolPicker
            label="Symbol of rule 1"
            value={symbol}
            symbols={symbols}
            onChange={setSymbol}
          />
        </span>
        <span className="text-small text-muted-foreground">{symbol || 'none'}</span>
      </Row>
      <Row label="Disabled">
        <SymbolPicker label="Disabled" value="" symbols={symbols} onChange={() => {}} disabled />
      </Row>
    </div>
  );
  // #endregion
}

export default defineEntry({
  id: 'symbol-picker',
  name: 'Symbol picker',
  group: 'Forms',
  status: 'stable',
  file: 'components/symbol-picker.tsx',
  purpose: 'A map symbol (icon of points, pattern of polygons) or none, from a searchable grid.',
  use: ['Style editors: the symbol of a rule or of missing values.'],
  dontUse: ['Interface icons: they are lucide icons named by role (icons.ts).'],
  a11y: [
    'The trigger is named by its label and the chosen symbol.',
    'The grid is a listbox with one tab stop: arrow keys, Home, End move; Enter or Space chooses; the search field moves into it with Arrow down.',
  ],
  tokens: ['input (border)', 'accent (hover, chosen)', 'ring (chosen, focus)'],
  decision: {
    choice: 'A square trigger that shows the symbol itself, opening a grid with search.',
    why: 'The legacy select listed hundreds of names; a symbol is recognised by its picture.',
  },
  exports: ['SymbolOption', 'SymbolPickerProps', 'SymbolPicker'],
  examples: [{ id: 'picker', title: 'Picker and disabled', render: () => <Example /> }],
});
