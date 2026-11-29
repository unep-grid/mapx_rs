// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { I18nContext, type I18n } from '@/i18n/context';
import { translate } from '@/i18n/translate';
import { axeViolations } from '@/test/axe';

import { type Center, createCenter, PAGE } from './center';
import { memoryNotes } from './db';
import { NotificationPanel } from './NotificationPanel';

const i18n: I18n = { language: 'en', requestedLanguage: 'en', setLanguage: async () => {}, t: (k, p) => translate(k, {}, p) };

function Harness({ center }: { center: Center }) {
  const [open, setOpen] = useState(false);
  return (
    <I18nContext value={i18n}>
      <NotificationPanel center={center} id="nc" open={open} onOpenChange={setOpen} />
    </I18nContext>
  );
}

const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('NotificationPanel', () => {
  it('counts unread notes on the bell, lists them newest first when open, and marks them seen', async () => {
    const center = createCenter({ db: memoryNotes() });
    center.setProject('P');
    center.notify({ title: 'Settings saved', level: 'success' });
    center.notify({ title: 'Could not save', level: 'error', description: 'Try again' });
    render(<Harness center={center} />);
    const bell = screen.getByRole('button', { name: 'Notifications, 2' });
    expect(bell).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(bell);
    const panel = screen.getByRole('region', { name: 'Notifications' });
    const items = within(panel).getAllByRole('listitem');
    expect(items.map((li) => li.querySelector('span')?.textContent)).toEqual(['Could not save', 'Settings saved']);
    expect(within(panel).getByText('Try again')).toBeInTheDocument();
    expect(center.getSnapshot().unread).toBe(0);
    expect(bell).toHaveAttribute('data-attached', 'above');
    expect(await axeViolations()).toEqual([]);
  });

  it('shows a running job with its progress and steps, and a ring on the bell', async () => {
    const center = createCenter({ db: memoryNotes() });
    center.setProject('P');
    const job = center.task({ title: 'Adding 2 files to the map' });
    render(<Harness center={center} />);
    expect(document.querySelector('[data-slot="panel-handle-busy"]')).not.toBeNull();
    act(() => {
      job.update({ progress: 40 });
      job.line('a', 'a.geojson: reading', { progress: 80 });
      job.line('b', 'b.geojson: checking', { progress: null });
    });
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    const bars = screen.getAllByRole('progressbar');
    expect(bars.map((b) => b.getAttribute('aria-valuenow'))).toEqual(['40', '80', null]);
    expect(screen.getByText('Running')).toBeInTheDocument();
    act(() => job.done({ title: '2 files added' }));
    expect(document.querySelector('[data-slot="panel-handle-busy"]')).toBeNull();
    expect(screen.queryAllByRole('progressbar')).toHaveLength(0);
    expect(screen.getByText('Done')).toBeInTheDocument();
    expect(await axeViolations()).toEqual([]);
  });

  it('loads older notes on request, and clears the history', async () => {
    const db = memoryNotes();
    const writer = createCenter({ db });
    writer.setProject('P');
    for (let i = 0; i < PAGE + 5; i++) writer.notify({ title: `note ${i}`, preview: false });
    await flush();
    const center = createCenter({ db });
    center.setProject('P');
    await flush();
    render(<Harness center={center} />);
    fireEvent.click(screen.getByRole('button', { name: /Notifications/ }));
    const list = screen.getByRole('list', { name: 'Notifications' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(PAGE + 1);
    fireEvent.click(screen.getByRole('button', { name: 'Show older' }));
    await flush();
    expect(within(list).getAllByRole('listitem').length).toBe(PAGE + 5);
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await flush();
    expect(screen.getByText('No notifications')).toBeInTheDocument();
    expect(db.all()).toHaveLength(0);
  });
});
