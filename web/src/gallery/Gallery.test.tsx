// SPDX-License-Identifier: GPL-3.0-or-later
// The gallery app: every entry page renders each example in the light and
// the dark theme with its code; the contact sheet shows every entry in both
// columns, with unique state ids, and passes axe.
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

describe('Gallery', () => {
  it.each(ENTRIES.map((e) => [e.id, e] as const))(
    '%s: its page, each example in both themes',
    (_, entry) => {
      const view = renderAt(entry.id);
      expect(screen.getByRole('heading', { level: 1, name: entry.name })).toBeInTheDocument();
      for (const ex of entry.examples) {
        for (const theme of ['Color light', 'Color dark']) {
          const region = screen.getByRole('region', { name: `${ex.title}, ${theme}` });
          expect(region).toHaveAttribute('data-theme', theme === 'Color dark' ? 'dark' : 'light');
        }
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
    const link = within(nav).getByRole('link', { name: /Chip picker/ });
    expect(link).toHaveAttribute('href', '#chip-picker');
    expect(within(nav).queryByRole('link', { name: /^Tabs/ })).toBeNull();
    act(() => {
      window.location.hash = 'chip-picker';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    const title = screen.getByRole('heading', { level: 1, name: 'Chip picker' });
    expect(title).toHaveFocus();
    expect(within(nav).getByRole('link', { name: /Chip picker/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('shows a bad hash as the overview', () => {
    renderAt('%E0%A4%A');
    expect(screen.getByRole('heading', { level: 1, name: 'MapX UI Gallery' })).toBeInTheDocument();
  });

  it('opens a dialog of the dark column inside that column', () => {
    renderAt('sheet');
    const dark = screen.getByRole('region', { name: 'Color dark' });
    fireEvent.click(within(dark).getByRole('button', { name: 'Open dialog' }));
    expect(dark).toContainElement(screen.getByRole('dialog', { name: 'Share view' }));
  });

  it('shows every entry in both columns of the contact sheet, state ids unique', async () => {
    renderAt('sheet');
    for (const theme of ['Color light', 'Color dark']) {
      const column = screen.getByRole('region', { name: theme });
      for (const e of ENTRIES) {
        const section = column.querySelector<HTMLElement>(`[data-gallery-entry="${e.id}"]`);
        expect(section, `${theme}: ${e.id}`).not.toBeNull();
        if (section) {
          expect(
            within(section).getAllByRole('heading', { level: 2, name: e.name })[0],
          ).toBeVisible();
        }
      }
      const ids = [...column.querySelectorAll('[data-state-id]')].map((el) =>
        el.getAttribute('data-state-id'),
      );
      expect(ids.length).toBeGreaterThan(150);
      expect(new Set(ids).size, `${theme}: duplicate state ids`).toBe(ids.length);
    }
    expect(await axeViolations()).toEqual([]);
  });
});
