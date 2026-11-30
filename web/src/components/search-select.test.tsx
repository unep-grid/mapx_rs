// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

import { axeViolations } from '@/test/axe';

import { SearchSelect, type SearchSelectOption } from './search-select';

const OPTIONS: SearchSelectOption[] = [
  { value: 'pop_2020', label: 'pop_2020', meta: 'numeric' },
  { value: 'area_km2', label: 'area_km2', meta: 'numeric' },
  { value: 'country_iso', label: 'country_iso', meta: 'text' },
];

function Harness({ initial = '' }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <SearchSelect
      label="Primary attribute"
      value={value}
      onChange={setValue}
      options={OPTIONS}
      placeholder="Choose an attribute"
    />
  );
}

describe('SearchSelect', () => {
  it('filters options as the user types and selects via keyboard', async () => {
    render(<Harness />);
    const input = screen.getByRole('combobox', { name: 'Primary attribute' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'iso' } });
    expect(screen.getByRole('option', { name: /country_iso/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /pop_2020/ })).toBeNull();

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input).toHaveValue('country_iso');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(await axeViolations()).toEqual([]);
  });

  it('clears the selection with the clear button', () => {
    render(<Harness initial="area_km2" />);
    expect(screen.getByRole('combobox', { name: 'Primary attribute' })).toHaveValue('area_km2');
    fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(screen.getByRole('combobox', { name: 'Primary attribute' })).toHaveValue('');
  });
});
