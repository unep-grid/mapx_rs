// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';

import { axeViolations } from '@/test/axe';

import { SearchPicker } from './picker-field';
import { type MockSource, MOCK_SOURCES, mockResolver } from '@/gallery/search-mock';

function Harness({
  multiple = false,
  initial = [],
  error,
  resolver = mockResolver,
}: {
  resolver?: typeof mockResolver;
  multiple?: boolean;
  initial?: MockSource[];
  error?: string;
}) {
  const [value, setValue] = useState<MockSource[]>(initial);
  return (
    <SearchPicker
      label="Source layer"
      resolver={resolver}
      value={value}
      onChange={setValue}
      multiple={multiple}
      windowTitle="Select source"
      error={error}
    />
  );
}

const settle = () => act(() => vi.advanceTimersByTimeAsync(250));
const field = () => screen.getByRole('group', { name: 'Source layer' });
const open = async () => {
  fireEvent.click(within(field()).getByRole('button', { name: 'Choose…' }));
  await settle();
  return screen.getByRole('dialog', { name: 'Select source' });
};

describe('SearchPicker', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('picks one in its window and shows it as a chip', async () => {
    render(<Harness />);
    expect(field()).toHaveTextContent('Nothing chosen');
    const win = await open();
    expect(win.parentElement).toBe(document.body);
    expect(within(win).getByRole('combobox', { name: 'Source layer' })).toHaveFocus();
    const select = within(win).getByRole('button', { name: 'Select' });
    expect(select).toBeDisabled();
    fireEvent.click(within(win).getAllByRole('option')[1] as HTMLElement);
    fireEvent.click(select);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(field()).getByRole('listitem')).toHaveTextContent('Layer 02');

    fireEvent.click(within(field()).getByRole('button', { name: 'Remove Layer 02' }));
    expect(field()).toHaveTextContent('Nothing chosen');
  });

  it('keeps the choice on Cancel and takes a double click at once', async () => {
    const first = MOCK_SOURCES[0] as MockSource;
    render(<Harness initial={[first]} />);
    let win = await open();
    fireEvent.click(within(win).getAllByRole('option')[4] as HTMLElement);
    fireEvent.click(within(win).getByRole('button', { name: 'Cancel' }));
    expect(within(field()).getByRole('listitem')).toHaveTextContent('to remove');

    win = await open();
    fireEvent.doubleClick(within(win).getAllByRole('option')[4] as HTMLElement);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(field()).getByRole('listitem')).toHaveTextContent('Layer 05');
  });

  it('picks several, the chosen ones marked when opened again', async () => {
    render(<Harness multiple />);
    let win = await open();
    const options = within(win).getAllByRole('option');
    fireEvent.click(options[0] as HTMLElement);
    fireEvent.click(options[2] as HTMLElement);
    fireEvent.click(within(win).getByRole('button', { name: 'Select (2)' }));
    expect(within(field()).getAllByRole('listitem')).toHaveLength(2);

    win = await open();
    const again = within(win).getAllByRole('option');
    expect(again.filter((o) => o.getAttribute('aria-selected') === 'true')).toHaveLength(2);
  });

  it('has no axe violation, closed with an error or open', async () => {
    render(<Harness error="Choose a source" />);
    expect(screen.getByText('Choose a source')).toBeInTheDocument();
    await open();
    vi.useRealTimers();
    expect(await axeViolations()).toEqual([]);
  });

  it('does not bring back a chip removed while its window is open', async () => {
    render(<Harness multiple initial={MOCK_SOURCES.slice(3, 5)} />);
    const win = await open();
    fireEvent.click(within(win).getAllByRole('option')[5] as HTMLElement);
    fireEvent.click(within(field()).getByRole('button', { name: 'Remove Layer 01' }));
    fireEvent.click(within(win).getByRole('button', { name: 'Select (2)' }));
    expect(
      within(field())
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Layer 02', 'Layer 06']);
  });

  it('drops a choice made in another scope: it may not be in the new one', async () => {
    const view = render(<Harness />);
    const win = await open();
    fireEvent.click(within(win).getAllByRole('option')[0] as HTMLElement);
    expect(within(win).getByRole('button', { name: 'Select' })).toBeEnabled();
    // Another search (another project, a source left out): the draft is void.
    const other = { ...mockResolver, search: mockResolver.search.bind(mockResolver) };
    view.rerender(<Harness resolver={other} />);
    await settle();
    expect(within(win).getByRole('button', { name: 'Select' })).toBeDisabled();
  });
});
