// SPDX-License-Identifier: GPL-3.0-or-later
// The catalog app: every entry page renders each example in the light and
// the dark theme with its code; the contact sheet shows every entry in both
// columns, with unique state ids, and passes axe.
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { TooltipProvider } from '@/components/ui/tooltip';
import { axeViolations } from '@/test/axe';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { Catalog } from './Catalog';
import { ENTRIES } from './registry';

const renderAt = (hash: string) => {
  window.location.hash = hash;
  return render(
    <ThemeProvider>
      <TooltipProvider>
        <Catalog />
      </TooltipProvider>
    </ThemeProvider>,
  );
};

describe('Catalog', () => {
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

  it('lists and filters the entries, and opens one', () => {
    renderAt('');
    const nav = screen.getByRole('navigation', { name: 'Catalog' });
    fireEvent.change(within(nav).getByRole('searchbox', { name: 'Filter the catalog' }), {
      target: { value: 'chip' },
    });
    expect(within(nav).getByRole('button', { name: /Chip picker/ })).toBeInTheDocument();
    expect(within(nav).queryByRole('button', { name: /^Tabs/ })).toBeNull();
    act(() => {
      fireEvent.click(within(nav).getByRole('button', { name: /Chip picker/ }));
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    expect(screen.getByRole('heading', { level: 1, name: 'Chip picker' })).toBeInTheDocument();
  });

  it('shows every entry in both columns of the contact sheet, state ids unique', async () => {
    renderAt('sheet');
    for (const theme of ['Color light', 'Color dark']) {
      const column = screen.getByRole('region', { name: theme });
      for (const e of ENTRIES) {
        expect(
          column.querySelector(`[data-catalog-entry="${e.id}"]`),
          `${theme}: ${e.id}`,
        ).not.toBeNull();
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
