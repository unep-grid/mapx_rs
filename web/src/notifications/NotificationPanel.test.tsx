// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { I18nContext, type I18n } from '@/i18n/context';
import { translate } from '@/i18n/translate';
import { axeViolations } from '@/test/axe';

import { type Center, createCenter, PAGE } from './center';
import { memoryNotes } from './db';
import { AUTO_CLOSE_MS, NotificationAnnouncer, NotificationPanel } from './NotificationPanel';

const i18n: I18n = {
  language: 'en',
  requestedLanguage: 'en',
  setLanguage: async () => {},
  t: (k, p) => translate(k, {}, p),
};

function Harness({ center, covered = false }: { center: Center; covered?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <I18nContext value={i18n}>
      <NotificationAnnouncer center={center} />
      <NotificationPanel
        center={center}
        id="nc"
        open={open}
        onOpenChange={setOpen}
        covered={covered}
      />
    </I18nContext>
  );
}

const flush = () =>
  act(async () => {
    for (let i = 0; i < 60; i++) await Promise.resolve();
  });

function scoped() {
  const center = createCenter({ db: memoryNotes() });
  center.setScope('u1', 'P');
  return center;
}

describe('NotificationPanel', () => {
  it('counts unread notes on the bell, lists them newest first when open, and marks them seen', async () => {
    const center = scoped();
    center.notify({ title: 'Settings saved', level: 'success', reveal: false });
    center.notify({
      title: 'Could not save',
      level: 'error',
      description: 'Try again',
      reveal: false,
    });
    await flush();
    render(<Harness center={center} />);
    const bell = screen.getByRole('button', { name: 'Notifications, 2' });
    fireEvent.click(bell);
    const panel = screen.getByRole('region', { name: 'Notifications' });
    expect(
      within(panel)
        .getAllByRole('listitem')
        .map((li) => li.querySelector('span')?.textContent),
    ).toEqual(['Could not save', 'Settings saved']);
    expect(within(panel).getByText('Try again')).toBeInTheDocument();
    // Unread when it opened: marked "New" (MapX blue), no other emphasis, while it stays open.
    expect(within(panel).getAllByText('New')).toHaveLength(2);
    expect(center.getSnapshot().unread).toBe(0);
    expect(bell).toHaveAttribute('data-attached', 'above');
    expect(await axeViolations()).toEqual([]);
  });

  it('opens by itself on a new note, highlighted and said, and closes again when untouched', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const center = scoped();
    render(<Harness center={center} />);
    expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();
    act(() => void center.notify({ title: 'Settings saved', level: 'success' }));
    const panel = screen.getByRole('region', { name: 'Notifications' });
    expect(panel.querySelector('[data-revealed]')?.textContent).toContain('Settings saved');
    expect(screen.getByRole('status')).toHaveTextContent('Settings saved');
    act(() => void center.notify({ title: 'Could not save', level: 'error' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Could not save');
    act(() => vi.advanceTimersByTime(AUTO_CLOSE_MS));
    expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();
    // Touched, it stays.
    act(() => void center.notify({ title: 'Saved again' }));
    fireEvent.pointerEnter(screen.getByRole('region', { name: 'Notifications' }));
    act(() => vi.advanceTimersByTime(2 * AUTO_CLOSE_MS));
    expect(screen.getByRole('region', { name: 'Notifications' })).toBeInTheDocument();
    vi.useRealTimers();
  });

  it('shows a running job with its progress and steps in the panel, with no ring on the bell', async () => {
    const center = scoped();
    render(<Harness center={center} />);
    const job = center.task({ title: 'Adding 2 files to the map', reveal: false });
    await flush();
    expect(screen.getByRole('button', { name: 'Notifications, 1' })).toBeInTheDocument();
    act(() => {
      job.update({ progress: 40 });
      job.line('a', 'a.geojson: reading', { progress: 80 });
      job.line('b', 'b.geojson: checking', { progress: null });
    });
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    expect(screen.getAllByRole('progressbar').map((b) => b.getAttribute('aria-valuenow'))).toEqual([
      '40',
      '80',
      null,
    ]);
    expect(screen.getByText('Running')).toBeInTheDocument();
    act(() => job.done({ title: '2 files added' }));
    expect(screen.queryAllByRole('progressbar')).toHaveLength(0);
    expect(screen.getByText('Done')).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
  });

  it('loads older notes on request, and clears the history', async () => {
    const db = memoryNotes();
    const writer = createCenter({ db });
    writer.setScope('u1', 'P');
    for (let i = 0; i < PAGE + 5; i++) writer.notify({ title: `note ${i}`, reveal: false });
    const center = createCenter({ db });
    center.setScope('u1', 'P');
    await flush();
    render(<Harness center={center} />);
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    const list = screen.getByRole('list', { name: 'Notifications' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(PAGE + 1);
    fireEvent.click(screen.getByRole('button', { name: 'Show older' }));
    await flush();
    expect(within(list).getAllByRole('listitem')).toHaveLength(PAGE + 5);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await flush();
    expect(screen.getByText('No notifications')).toBeInTheDocument();
    expect(db.all()).toHaveLength(0);
  });

  it('behind a sheet, does not open by itself nor count notes as seen, but still says them', () => {
    const center = scoped();
    render(<Harness center={center} covered />);
    act(() => void center.notify({ title: 'Settings saved' }));
    expect(screen.queryByRole('region', { name: 'Notifications' })).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Settings saved');
    expect(center.getSnapshot().unread).toBe(1);
  });
});
