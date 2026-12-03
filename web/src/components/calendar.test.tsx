// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { Calendar, monthGrid } from './calendar';

const DAY = 86_400_000;
const NOV_28 = Date.UTC(2026, 10, 28);
/** Daily steps to Nov 30, then four hourly steps on Dec 3. */
const DATES = [
  ...Array.from({ length: 10 }, (_, i) => Date.UTC(2026, 10, 21) + i * DAY),
  ...[0, 6, 12, 18].map((h) => Date.UTC(2026, 11, 3, h)),
];

function show(value = NOV_28) {
  const onChange = vi.fn();
  render(
    <Calendar
      dates={DATES}
      value={value}
      onChange={onChange}
      language="en"
      label="Dates with data"
      previousLabel="Previous month"
      nextLabel="Next month"
      timesLabel="Times of the day"
    />,
  );
  return onChange;
}

describe('Calendar', () => {
  it('lays a month out in weeks from Monday', () => {
    const weeks = monthGrid(Date.UTC(2026, 10, 1));
    // November 2026 starts on a Sunday: six leading days.
    expect(weeks[0]?.slice(0, 7)).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
      Date.UTC(2026, 10, 1),
    ]);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
  });

  it('chooses a day with data, not one without', async () => {
    const onChange = show();
    const grid = screen.getByRole('grid', { name: 'Dates with data' });
    expect(screen.getByText('November 2026')).toBeInTheDocument();
    const chosen = within(grid).getByRole('button', { name: 'November 28, 2026' });
    expect(chosen).toHaveAttribute('aria-pressed', 'true');
    expect(chosen).toHaveAttribute('tabindex', '0');
    fireEvent.click(within(grid).getByRole('button', { name: 'November 5, 2026' }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(within(grid).getByRole('button', { name: 'November 22, 2026' }));
    expect(onChange).toHaveBeenCalledWith(Date.UTC(2026, 10, 22));
    expect(screen.getByRole('button', { name: 'Previous month' })).toBeDisabled();
    // Another month: its first day with data takes the tab stop.
    fireEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(screen.getByRole('button', { name: 'December 3, 2026' })).toHaveAttribute(
      'tabindex',
      '0',
    );
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('moves by keys across months and lists the times of an hourly day', async () => {
    const onChange = show(Date.UTC(2026, 11, 3, 6));
    expect(screen.getByText('December 2026')).toBeInTheDocument();
    const times = screen.getByRole('group', { name: 'Times of the day' });
    expect(
      within(times)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['12:00 AM', '06:00 AM', '12:00 PM', '06:00 PM']);
    fireEvent.click(within(times).getByRole('button', { name: '12:00 PM' }));
    expect(onChange).toHaveBeenCalledWith(Date.UTC(2026, 11, 3, 12));
    // Up a week, then Home to the first step: November again.
    const grid = screen.getByRole('grid');
    await act(async () => {
      fireEvent.keyDown(grid, { key: 'Home' });
      await new Promise((r) => requestAnimationFrame(r));
    });
    expect(screen.getByText('November 2026')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'November 21, 2026' })).toHaveFocus();
  });
});
