// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen, within } from '@testing-library/react';

import { axeViolations } from '@/test/axe';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { Gallery } from './Gallery';
import { ALL_STATE_IDS, GALLERY_SECTIONS } from './sections';

const renderGallery = () =>
  render(
    <ThemeProvider>
      <TooltipProvider>
        <Gallery />
      </TooltipProvider>
    </ThemeProvider>,
  );

describe('Gallery', () => {
  it('shows every component section in the light and the dark column', () => {
    renderGallery();
    for (const theme of ['Color light', 'Color dark']) {
      const column = screen.getByRole('region', { name: theme });
      for (const name of GALLERY_SECTIONS) {
        expect(
          within(column).getByRole('heading', { level: 3, name }),
          `${theme}: ${name}`,
        ).toBeInTheDocument();
      }
    }
  });

  it('renders the full state inventory, exactly once, in each column', () => {
    renderGallery();
    for (const theme of ['Color light', 'Color dark']) {
      const ids = [
        ...screen.getByRole('region', { name: theme }).querySelectorAll('[data-state-id]'),
      ].map((el) => el.getAttribute('data-state-id'));
      expect([...ids].sort(), theme).toEqual([...ALL_STATE_IDS].sort());
    }
  });

  it('opens floating content inside the themed column', () => {
    renderGallery();
    const dark = screen.getByRole('region', { name: 'Color dark' });
    fireEvent.click(within(dark).getByRole('button', { name: 'Open dialog' }));
    expect(dark).toContainElement(screen.getByRole('dialog', { name: 'Share view' }));
  });

  it('has no axe violations', async () => {
    renderGallery();
    expect(await axeViolations()).toEqual([]);
  });
});
