// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';

import { axeViolations } from '@/test/axe';

import { SearchBrowser, type SearchRequest, type SearchResolver } from './search-browser';
import {
  MOCK_SOURCES,
  type MockFacets,
  type MockSource,
  mockResolver,
  mockSearch,
} from '@/gallery/search-mock';

function Harness({
  resolver = mockResolver,
  multiple = false,
  onConfirm,
}: {
  resolver?: SearchResolver<MockSource, MockFacets>;
  multiple?: boolean;
  onConfirm?: (s: MockSource) => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  return (
    <SearchBrowser
      resolver={resolver}
      label="Sources"
      selected={selected}
      multiple={multiple}
      onConfirm={onConfirm}
      onPick={(s) =>
        setSelected((now) =>
          !multiple ? [s.id] : now.includes(s.id) ? now.filter((i) => i !== s.id) : [...now, s.id],
        )
      }
    />
  );
}

const settle = () => act(() => vi.advanceTimersByTimeAsync(250));
const titles = () =>
  screen.getAllByRole('option').map((o) => o.textContent?.replace(/\s+/g, ' ').trim());

describe('SearchBrowser', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('lists the first page with its count and tells homonyms apart', async () => {
    render(<Harness />);
    expect(screen.getByRole('status')).toHaveTextContent('Searching…');
    await settle();
    expect(screen.getAllByRole('option')).toHaveLength(10);
    expect(screen.getByRole('status')).toHaveTextContent('10 of 43');

    fireEvent.change(screen.getByRole('combobox', { name: 'Sources' }), {
      target: { value: 'to remove' },
    });
    await settle();
    expect(titles()).toEqual([
      'to removevector · polygon · ~291 rows',
      'to removevector · point · ~948 rows',
      'to removetabular · ~12 rows',
    ]);
    expect(screen.getByRole('status')).toHaveTextContent('3 of 3');
    vi.useRealTimers();
    expect(await axeViolations()).toEqual([]);
  });

  it('asks the server once per question, the last one only', async () => {
    const search = vi.fn((r: SearchRequest) => Promise.resolve(mockSearch(r)));
    render(<Harness resolver={{ ...mockResolver, search }} />);
    await settle();
    const box = screen.getByRole('combobox', { name: 'Sources' });
    fireEvent.change(box, { target: { value: 'l' } });
    fireEvent.change(box, { target: { value: 'la' } });
    fireEvent.change(box, { target: { value: 'layer 4' } });
    await settle();
    expect(search.mock.calls.map(([r]) => r.text)).toEqual(['', 'layer 4']);
    expect(titles()).toHaveLength(1);
  });

  it('reads the next pages into the same list', async () => {
    render(<Harness />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    await settle();
    expect(screen.getAllByRole('option')).toHaveLength(20);
    expect(screen.getByRole('status')).toHaveTextContent('20 of 43');
    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
      await settle();
    }
    expect(screen.getAllByRole('option')).toHaveLength(43);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('moves with the arrows and picks with Enter or a click', async () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    await settle();
    const box = screen.getByRole('combobox', { name: 'Sources' });
    const options = screen.getAllByRole('option');
    expect(box).toHaveAttribute('aria-activedescendant', options[0]?.id);
    fireEvent.keyDown(box, { key: 'ArrowDown' });
    expect(box).toHaveAttribute('aria-activedescendant', options[1]?.id);
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(options[1]).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(box, { key: 'ArrowUp' });
    fireEvent.keyDown(box, { key: 'ArrowUp' });
    expect(box).toHaveAttribute('aria-activedescendant', options[9]?.id);
    fireEvent.click(options[3] as HTMLElement);
    expect(options[3]).toHaveAttribute('aria-selected', 'true');
    expect(options[1]).toHaveAttribute('aria-selected', 'false');
    fireEvent.doubleClick(options[3] as HTMLElement);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('toggles several rows when multiple', async () => {
    render(<Harness multiple />);
    await settle();
    const options = screen.getAllByRole('option');
    fireEvent.click(options[0] as HTMLElement);
    fireEvent.click(options[2] as HTMLElement);
    fireEvent.click(options[0] as HTMLElement);
    expect(options.filter((o) => o.getAttribute('aria-selected') === 'true')).toEqual([options[2]]);
    expect(screen.getByRole('listbox')).toHaveAttribute('aria-multiselectable', 'true');
  });

  it('filters, sorts and clears from the popover', async () => {
    const search = vi.fn((r: SearchRequest) => Promise.resolve(mockSearch(r)));
    render(<Harness resolver={{ ...mockResolver, search }} />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    const panel = screen.getByRole('dialog');
    fireEvent.change(within(panel).getByLabelText('From'), { target: { value: '2026-12-01' } });
    await settle();
    expect(search.mock.lastCall?.[0].filters).toEqual({ from: '2026-12-01' });
    expect(screen.getByRole('status')).toHaveTextContent('3 of 3');
    expect(screen.getByRole('button', { name: 'Filters (1 on)' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.click(within(panel).getByRole('button', { name: 'Clear filters' }));
    await settle();
    expect(search.mock.lastCall?.[0].filters).toEqual({});
    expect(screen.getByRole('status')).toHaveTextContent('10 of 43');
  });

  it('keeps a chosen filter offered when the matches no longer hold it', async () => {
    render(<Harness />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    const type = () => within(screen.getByRole('dialog')).getByRole('combobox', { name: 'Type' });
    fireEvent.click(type());
    fireEvent.click(screen.getByRole('option', { name: /^cog \(/ }));
    // No match of this text is a COG: the filter is still seen, and can be left.
    fireEvent.change(screen.getByRole('combobox', { name: 'Sources' }), {
      target: { value: 'to remove' },
    });
    await settle();
    expect(screen.getByRole('status')).toHaveTextContent('No match');
    expect(type()).toHaveTextContent('cog (0)');
    fireEvent.click(type());
    fireEvent.click(screen.getByRole('option', { name: 'Any' }));
    await settle();
    expect(screen.getByRole('status')).toHaveTextContent('3 of 3');
    fireEvent.click(type());
    expect(screen.queryByRole('option', { name: /^cog/ })).toBeNull();
  });

  it('shows the preview of the row in hand', async () => {
    render(<Harness resolver={{ ...mockResolver, preview: (s) => <p>Edited by {s.editor}</p> }} />);
    await settle();
    const preview = screen.getByRole('region', { name: 'Preview' });
    expect(preview).toHaveTextContent('Edited by lin@example.org');
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Sources' }), { key: 'ArrowDown' });
    expect(preview).toHaveTextContent('Edited by ada@example.org');
  });

  it('says a failure and tries again', async () => {
    let fail = true;
    const search = vi.fn((r: SearchRequest) =>
      fail ? Promise.reject(new Error('down')) : Promise.resolve(mockSearch(r)),
    );
    render(<Harness resolver={{ ...mockResolver, search }} />);
    await settle();
    expect(screen.getByRole('status')).toHaveTextContent('The search failed');
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(screen.getAllByRole('option')).toHaveLength(10);
  });

  it('says when nothing matches', async () => {
    render(<Harness />);
    await settle();
    fireEvent.change(screen.getByRole('combobox', { name: 'Sources' }), {
      target: { value: 'zzz' },
    });
    await settle();
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByRole('status')).toHaveTextContent('No match');
  });

  it('never picks a row of the former answer', async () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    await settle();
    const box = screen.getByRole('combobox', { name: 'Sources' });
    fireEvent.change(box, { target: { value: 'to remove' } });
    // The list still shows the former answer.
    fireEvent.keyDown(box, { key: 'Enter' });
    const stale = screen.getAllByRole('option')[0] as HTMLElement;
    fireEvent.click(stale);
    fireEvent.doubleClick(stale);
    expect(screen.getByRole('listbox')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryAllByRole('option', { selected: true })).toHaveLength(0);
    expect(onConfirm).not.toHaveBeenCalled();
    await settle();
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(screen.getAllByRole('option', { selected: true })).toHaveLength(1);
  });

  it('starts again for another search, not for another way to read rows', async () => {
    const search = vi.fn((r: SearchRequest) => Promise.resolve(mockSearch(r)));
    const other = vi.fn((r: SearchRequest) =>
      Promise.resolve(mockSearch(r, MOCK_SOURCES.slice(0, 3))),
    );
    const { rerender } = render(<Harness resolver={{ ...mockResolver, search }} />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    await settle();
    expect(screen.getAllByRole('option')).toHaveLength(20);

    // The same search, read otherwise: the pages stay.
    rerender(<Harness resolver={{ ...mockResolver, search, preview: (s) => <p>{s.editor}</p> }} />);
    await settle();
    expect(search).toHaveBeenCalledTimes(2);
    expect(screen.getAllByRole('option')).toHaveLength(20);

    // Another search (another project) while a next page is on its way.
    let late: (page: ReturnType<typeof mockSearch>) => void = () => undefined;
    search.mockImplementationOnce(
      () => new Promise<ReturnType<typeof mockSearch>>((resolve) => (late = resolve)),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    rerender(<Harness resolver={{ ...mockResolver, search: other }} />);
    // Nothing of the former scope is shown meanwhile.
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    await settle();
    late(mockSearch({ text: '', filters: {}, sort: 'title', offset: 20 }));
    await settle();
    expect(other).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole('option')).toHaveLength(3);
    expect(screen.getByRole('status')).toHaveTextContent('3 of 3');
  });

  it('says when a next page fails, tries again, and keeps the focus at the end', async () => {
    const search = vi.fn((r: SearchRequest) =>
      Promise.resolve(mockSearch(r, MOCK_SOURCES.slice(0, 15))),
    );
    render(<Harness resolver={{ ...mockResolver, search }} />);
    await settle();
    search.mockImplementationOnce(() => Promise.reject(new Error('down')));
    const more = screen.getByRole('button', { name: 'Show more' });
    fireEvent.click(more);
    await settle();
    expect(screen.getByRole('status')).toHaveTextContent('The search failed');
    expect(screen.getAllByRole('option')).toHaveLength(10);

    more.focus();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(screen.getAllByRole('option')).toHaveLength(15);
    expect(screen.getByRole('status')).toHaveTextContent('15 of 15');
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Sources' })).toHaveFocus();
  });
});
