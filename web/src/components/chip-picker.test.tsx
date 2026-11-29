// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';

import { axeViolations } from '@/test/axe';

import { ChipPicker, type PickerOption } from './chip-picker';

const GROUPS: PickerOption[] = [
  { id: 'public', label: 'Public' },
  { id: 'admins', label: 'Administrators' },
];

function Harness({
  search,
  initial = [],
}: {
  search?: (q: string, s: AbortSignal) => Promise<PickerOption[]>;
  initial?: PickerOption[];
}) {
  const [value, setValue] = useState<PickerOption[]>(initial);
  return (
    <form onSubmit={() => {}}>
      <ChipPicker
        label="Editors"
        value={value}
        onChange={setValue}
        options={GROUPS}
        search={search}
        hint="Groups and members"
      />
      <span data-testid="value">{value.map((v) => v.id).join(',')}</span>
    </form>
  );
}

const box = () => screen.getByRole('combobox', { name: 'Editors' });
const value = () => screen.getByTestId('value').textContent;

describe('ChipPicker', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  it('lists fixed and server matches, picks with the keyboard, removes chips', async () => {
    const search = vi.fn(async (q: string) =>
      [{ id: '7', label: 'ann@mapx.test' }].filter((o) => o.label.includes(q)),
    );
    render(<Harness search={search} initial={[{ id: 'public', label: 'Public' }]} />);
    // The chosen as chips, each with its remove button.
    const chosen = screen.getByRole('list', { name: 'Editors: chosen' });
    expect(within(chosen).getByText('Public')).toBeInTheDocument();
    fireEvent.focus(box());
    expect(box()).toHaveAttribute('aria-expanded', 'true');
    await act(async () => vi.advanceTimersByTimeAsync(250));
    const list = screen.getByRole('listbox', { name: 'Editors' });
    // Chosen ones are not offered again; the server's come after the groups.
    expect(
      within(list)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Administrators', 'ann@mapx.test']);
    expect(await axeViolations(document.body)).toEqual([]);
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    expect(box()).toHaveAttribute(
      'aria-activedescendant',
      within(list).getAllByRole('option')[1]?.id,
    );
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(value()).toBe('public,7');
    // Typing narrows; the server is asked once typing pauses.
    fireEvent.change(box(), { target: { value: 'adm' } });
    await act(async () => vi.advanceTimersByTimeAsync(250));
    expect(search).toHaveBeenLastCalledWith('adm', expect.any(AbortSignal));
    expect(
      within(list)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Administrators']);
    fireEvent.click(within(list).getByRole('option', { name: 'Administrators' }));
    expect(value()).toBe('public,7,admins');
    // Backspace in the empty box removes the last chip; a chip's button removes it.
    fireEvent.keyDown(box(), { key: 'Backspace' });
    expect(value()).toBe('public,7');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Public' }));
    expect(value()).toBe('7');
  });

  it('says when nothing matches, and Escape closes the list only', async () => {
    const onKey = vi.fn();
    render(
      <div onKeyDown={onKey}>
        <Harness search={async () => []} />
      </div>,
    );
    fireEvent.change(box(), { target: { value: 'zzz' } });
    await act(async () => vi.advanceTimersByTimeAsync(250));
    expect(screen.getByRole('status')).toHaveTextContent('No match');
    fireEvent.keyDown(box(), { key: 'Escape' });
    expect(box()).toHaveAttribute('aria-expanded', 'false');
    expect(onKey).not.toHaveBeenCalled();
  });

  it('never submits the form on Enter', () => {
    const submit = vi.fn((e: React.FormEvent) => e.preventDefault());
    render(
      <form onSubmit={submit}>
        <ChipPicker label="Editors" value={[]} onChange={vi.fn()} options={GROUPS} />
      </form>,
    );
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(submit).not.toHaveBeenCalled();
  });
});

describe('ChipPicker answers', () => {
  beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
  afterEach(() => vi.useRealTimers());

  it('never offers the answer to an older text', async () => {
    const search = vi.fn(async (q: string) => [{ id: q, label: `found ${q}` }]);
    render(<Harness search={search} />);
    fireEvent.change(box(), { target: { value: 'ann' } });
    await act(async () => vi.advanceTimersByTimeAsync(250));
    expect(screen.getByRole('option', { name: 'found ann' })).toBeInTheDocument();
    // A new text: until its answer, the old one is gone and Enter picks nothing from it.
    fireEvent.change(box(), { target: { value: 'bob' } });
    expect(screen.queryByRole('option', { name: 'found ann' })).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Searching');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(value()).toBe('');
    await act(async () => vi.advanceTimersByTimeAsync(250));
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(value()).toBe('bob');
  });

  it('leaves the keys of an input method alone, and closes when focus leaves', async () => {
    render(
      <>
        <Harness initial={[{ id: 'public', label: 'Public' }]} />
        <button type="button">After</button>
      </>,
    );
    fireEvent.focus(box());
    fireEvent.keyDown(box(), { key: 'Enter', isComposing: true });
    expect(value()).toBe('public');
    // Out through a chip's button, then away: the list closes.
    const remove = screen.getByRole('button', { name: 'Remove Public' });
    fireEvent.blur(box(), { relatedTarget: remove });
    expect(box()).toHaveAttribute('aria-expanded', 'true');
    fireEvent.blur(remove, { relatedTarget: screen.getByRole('button', { name: 'After' }) });
    expect(box()).toHaveAttribute('aria-expanded', 'false');
  });
});
