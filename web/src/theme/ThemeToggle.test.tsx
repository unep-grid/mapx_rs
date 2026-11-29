// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { createThemeController, STORAGE_KEY } from './controller';
import { ThemeProvider } from './ThemeProvider';
import { ThemeToggle } from './ThemeToggle';
import { useTheme } from './useTheme';

function Probe() {
  const { id } = useTheme();
  return <output data-testid="probe">{id}</output>;
}

function renderToggles(stored = 'color_light') {
  const storage = new Map<string, string>([[STORAGE_KEY, stored]]);
  const controller = createThemeController({
    storage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => void storage.set(k, v) },
    media: null,
    root: document.documentElement,
  });
  const utils = render(
    <ThemeProvider controller={controller}>
      <ThemeToggle />
      <Probe />
    </ThemeProvider>,
  );
  return { ...utils, storage };
}

describe('ThemeToggle', () => {
  afterEach(() => {
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.mxTheme;
  });

  it('shows the flags of the current theme as pressed toggles', () => {
    renderToggles('color_light');
    expect(screen.getByRole('button', { name: 'Toggle dark theme' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByRole('button', { name: 'Toggle vegetation cover theme' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Toggle water theme' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('switches theme by flipping one flag, persisted and applied to the root', () => {
    const { storage } = renderToggles('color_light');
    fireEvent.click(screen.getByRole('button', { name: 'Toggle dark theme' }));
    expect(screen.getByTestId('probe')).toHaveTextContent('color_dark');
    fireEvent.click(screen.getByRole('button', { name: 'Toggle water theme' }));
    expect(screen.getByTestId('probe')).toHaveTextContent('tree_dark');
    expect(storage.get(STORAGE_KEY)).toBe('tree_dark');
    expect(document.documentElement.dataset.mxTheme).toBe('tree_dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('has no accessibility violations', async () => {
    const { container } = renderToggles();
    expect(await axeViolations(container)).toEqual([]);
  });
});
