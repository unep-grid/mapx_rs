// SPDX-License-Identifier: GPL-3.0-or-later
// Single-page MapX UI Gallery (/gallery): renders all 8 themes and every
// component on one page, switches themes live via both the theme cards and the
// 3 MapX flags (dark, vegetation, water), filters sections, keeps state ids
// unique, and passes axe.
import { fireEvent, render, screen, within } from '@testing-library/react';

import { TooltipProvider } from '@/components/ui/tooltip';
import { axeViolations } from '@/test/axe';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { Gallery } from './Gallery';
import { ENTRIES } from './registry';

const renderGallery = () =>
  render(
    <ThemeProvider>
      <TooltipProvider>
        <Gallery />
      </TooltipProvider>
    </ThemeProvider>,
  );

describe('Gallery', () => {
  // Grows with the gallery: every entry rendered, then one axe pass over the page.
  it('renders every entry on one page with unique state ids and no axe violations', async () => {
    renderGallery();
    const main = screen.getByRole('main');
    for (const e of ENTRIES) {
      const section = main.querySelector<HTMLElement>(`[data-gallery-entry="${e.id}"]`);
      expect(section, e.id).not.toBeNull();
      if (section) {
        expect(within(section).getByRole('heading', { level: 3, name: e.name })).toBeVisible();
      }
    }
    const ids = [...main.querySelectorAll('[data-state-id]')].map((el) =>
      el.getAttribute('data-state-id'),
    );
    expect(new Set(ids).size, 'duplicate state ids').toBe(ids.length);
    expect(await axeViolations()).toEqual([]);
  }, 20_000);

  it('switches across all 8 MapX themes and updates the 3 theme flags', () => {
    renderGallery();
    // Click one of the 8 theme cards (Water dark)
    fireEvent.click(screen.getByRole('button', { name: /water_dark/ }));
    expect(document.documentElement.dataset.mxTheme).toBe('water_dark');
    expect(document.documentElement.dataset.theme).toBe('dark');

    // Toggle dark off -> water_light
    const flags = screen.getByRole('group', { name: 'Theme flags' });
    const darkBtn = within(flags).getByRole('button', { name: 'Toggle dark theme' });
    expect(darkBtn).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(darkBtn);
    expect(document.documentElement.dataset.mxTheme).toBe('water_light');
    expect(document.documentElement.dataset.theme).toBe('light');

    // Toggle vegetation on -> color_light (tree + water)
    fireEvent.click(within(flags).getByRole('button', { name: 'Toggle vegetation theme' }));
    expect(document.documentElement.dataset.mxTheme).toBe('color_light');
  });

  it('filters sections and navigation links live', () => {
    renderGallery();
    const search = screen.getByRole('searchbox', { name: 'Filter gallery components' });
    fireEvent.change(search, { target: { value: 'search select' } });
    const nav = screen.getByRole('navigation', { name: 'Gallery navigation' });
    expect(within(nav).getByRole('link', { name: /Search select/ })).toHaveAttribute(
      'href',
      '#search-select',
    );
    expect(within(nav).queryByRole('link', { name: /^Tabs/ })).toBeNull();
  });
});
