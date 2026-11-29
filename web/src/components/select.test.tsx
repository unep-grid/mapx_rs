// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from './ui/select';

function Example({ onValueChange }: { onValueChange?: (v: string) => void }) {
  return (
    <Select onValueChange={onValueChange}>
      <SelectTrigger aria-label="Basemap">
        <SelectValue placeholder="Choose a basemap" />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectLabel>Basemaps</SelectLabel>
          <SelectItem value="streets">Streets</SelectItem>
          <SelectItem value="satellite">Satellite</SelectItem>
          <SelectItem value="none" disabled>
            None
          </SelectItem>
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

describe('Select', () => {
  it('opens from the keyboard, picks an option and shows it', () => {
    const onValueChange = vi.fn();
    render(<Example onValueChange={onValueChange} />);
    const trigger = screen.getByRole('combobox', { name: 'Basemap' });
    expect(trigger).toHaveTextContent('Choose a basemap');
    fireEvent.keyDown(trigger, { key: 'Enter' });
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'None' })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(screen.getByRole('option', { name: 'Satellite' }));
    expect(onValueChange).toHaveBeenCalledWith('satellite');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(trigger).toHaveTextContent('Satellite');
  });

  it('has no axe violations, closed and open', async () => {
    render(<Example />);
    expect(await axeViolations()).toEqual([]);
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Basemap' }), { key: 'Enter' });
    expect(await axeViolations()).toEqual([]);
  });
});
