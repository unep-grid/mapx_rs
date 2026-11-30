// SPDX-License-Identifier: GPL-3.0-or-later
// The gallery app: every entry page shows its parts in order and each
// example with its sample; the nav lists entries as links and moves the focus
// to the opened page; the sun / moon button switches the page theme; the
// contact sheet shows every entry, state ids unique, and passes axe.
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { TooltipProvider } from '@/components/ui/tooltip';
import { axeViolations } from '@/test/axe';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { Gallery } from './Gallery';
import { ENTRIES } from './registry';

const renderAt = (hash: string) => {
  window.location.hash = hash;
  return render(
    <ThemeProvider>
      <TooltipProvider>
        <Gallery />
      </TooltipProvider>
    </ThemeProvider>,
  );
};

const go = (hash: string) =>
  act(() => {
    window.location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });

describe('Gallery', () => {
  it.each(ENTRIES.map((e) => [e.id, e] as const))(
    '%s: its page, parts in order, each example',
    (_, entry) => {
      const view = renderAt(entry.id);
      expect(screen.getByRole('heading', { level: 1, name: entry.name })).toBeInTheDocument();
      const parts = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
      expect(parts[0]).toBe('Usage');
      expect(parts[1]).toBe('Examples');
      expect(parts.at(-1)).toBe('Decision');
      for (const ex of entry.examples) {
        expect(screen.getByRole('region', { name: `${ex.title}, sample` })).toBeInTheDocument();
      }
      view.unmount();
    },
  );

  it('lists and filters the entries as links; opening one moves the focus to its title', () => {
    renderAt('');
    const nav = screen.getByRole('navigation', { name: 'Gallery' });
    fireEvent.change(within(nav).getByRole('searchbox', { name: 'Filter the gallery' }), {
      target: { value: 'chip' },
    });
    expect(within(nav).getByRole('link', { name: /Chip picker/ })).toHaveAttribute(
      'href',
      '#chip-picker',
    );
    expect(within(nav).queryByRole('link', { name: /^Tabs/ })).toBeNull();
    go('chip-picker');
    expect(screen.getByRole('heading', { level: 1, name: 'Chip picker' })).toHaveFocus();
    expect(within(nav).getByRole('link', { name: /Chip picker/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('shows a bad hash as the overview', () => {
    renderAt('%E0%A4%A');
    expect(screen.getByRole('heading', { level: 1, name: 'MapX UI Gallery' })).toBeInTheDocument();
  });

  it('switches the whole page between light and dark with one button', () => {
    renderAt('button');
    const before = document.documentElement.dataset.theme;
    const sw = screen.getByRole('button', { name: 'Dark theme' });
    fireEvent.click(sw);
    expect(document.documentElement.dataset.theme).not.toBe(before);
    expect(sw).toHaveAttribute('aria-pressed', before === 'dark' ? 'false' : 'true');
    fireEvent.click(sw);
    expect(document.documentElement.dataset.theme).toBe(before);
  });

  it('shows every entry on the contact sheet, named, state ids unique, axe clean', async () => {
    renderAt('sheet');
    const main = screen.getByRole('main');
    for (const e of ENTRIES) {
      const section = main.querySelector<HTMLElement>(`[data-gallery-entry="${e.id}"]`);
      expect(section, e.id).not.toBeNull();
      if (section) expect(within(section).getByRole('link', { name: e.name })).toBeVisible();
    }
    const ids = [...main.querySelectorAll('[data-state-id]')].map((el) =>
      el.getAttribute('data-state-id'),
    );
    expect(new Set(ids).size, 'duplicate state ids').toBe(ids.length);
    expect(await axeViolations()).toEqual([]);
  });
});
