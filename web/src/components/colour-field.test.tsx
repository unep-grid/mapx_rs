// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

import { type ColourValue, ColourField, hex6 } from './colour-field';

function Example({ onColour }: { onColour: (c: string) => void }) {
  const [value, setValue] = useState<ColourValue>({ color: '#000000', opacity: 1 });
  return (
    <ColourField
      label="Fill"
      value={value}
      swatches={[]}
      onChange={(next) => {
        setValue(next);
        onColour(next.color);
      }}
    />
  );
}

describe('ColourField', () => {
  it('reads hex colours, short ones too', () => {
    expect(hex6('#abc')).toBe('#aabbcc');
    expect(hex6('#12AB34')).toBe('#12ab34');
    expect(hex6('#12345')).toBeNull();
  });

  it('keeps the typed hex while typing, through a valid short form', () => {
    const seen: string[] = [];
    render(<Example onColour={(c) => seen.push(c)} />);
    fireEvent.click(screen.getByRole('button', { name: /^Fill/ }));
    const hex = screen.getByLabelText('Hex colour');
    for (const typed of ['#1', '#12', '#123', '#1234', '#12345', '#123456']) {
      fireEvent.change(hex, { target: { value: typed } });
      expect(hex).toHaveValue(typed);
    }
    expect(seen.at(-1)).toBe('#123456');
  });
});
