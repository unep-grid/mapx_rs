// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';

import { axeViolations } from '@/test/axe';

import { SearchSelect, type SearchSelectOption } from './search-select';

const OPTIONS: SearchSelectOption[] = [
  { value: 'pop_2020', label: 'pop_2020', meta: 'numeric' },
  { value: 'area_km2', label: 'area_km2', meta: 'numeric' },
  { value: 'country_iso', label: 'country_iso', meta: 'text' },
];

function SingleHarness({ initial = '' }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <SearchSelect
      label="Primary attribute"
      value={value}
      onChange={(v) => setValue(v)}
      options={OPTIONS}
      placeholder="Choose an attribute"
    />
  );
}

function MultiHarness({
  initial = [],
  search,
}: {
  initial?: SearchSelectOption[];
  search?: (q: string, s: AbortSignal) => Promise<SearchSelectOption[]>;
}) {
  const [value, setValue] = useState<SearchSelectOption[]>(initial);
  return (
    <SearchSelect
      multiple
      label="Countries"
      value={value}
      onChange={setValue}
      options={search ? [] : OPTIONS}
      search={search}
    />
  );
}

describe('SearchSelect', () => {
  it('single mode: filters as you type, selects via keyboard, and clears', async () => {
    render(<SingleHarness />);
    const input = screen.getByRole('combobox', { name: 'Primary attribute' });
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: 'iso' } });
    expect(screen.getByRole('option', { name: /country_iso/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /pop_2020/ })).toBeNull();

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input).toHaveValue('country_iso');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(await axeViolations()).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Remove country_iso' }));
    expect(input).toHaveValue('');
  });

  it('multiple mode: adds removable chips, removes last with Backspace, and passes axe', async () => {
    render(<MultiHarness initial={OPTIONS.slice(0, 1)} />);
    const chosen = screen.getByRole('list', { name: 'Countries: chosen' });
    expect(within(chosen).getByText('pop_2020')).toBeInTheDocument();

    const input = screen.getByRole('combobox', { name: 'Countries' });
    fireEvent.focus(input);
    fireEvent.click(screen.getByRole('option', { name: /area_km2/ }));
    expect(within(chosen).getByText('area_km2')).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);

    fireEvent.keyDown(input, { key: 'Backspace' });
    expect(within(chosen).queryByText('area_km2')).toBeNull();
    expect(within(chosen).getByText('pop_2020')).toBeInTheDocument();
  });

  it('async server search: debounces and lists returned matches', async () => {
    vi.useFakeTimers();
    const search = vi.fn(async (q: string) =>
      q ? [{ value: 'u1', label: 'ana@x.org', meta: 'Editor' }] : [],
    );
    render(<MultiHarness search={search} />);
    const input = screen.getByRole('combobox', { name: 'Countries' });
    fireEvent.change(input, { target: { value: 'ana' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    expect(search).toHaveBeenCalledWith('ana', expect.any(AbortSignal));
    expect(screen.getByRole('option', { name: /ana@x.org/ })).toBeInTheDocument();
    vi.useRealTimers();
  });
});
