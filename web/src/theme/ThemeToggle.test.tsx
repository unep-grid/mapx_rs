// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';

import { I18nContext } from '@/i18n/context';
import { focusRing } from '@/lib/focus';

import { createThemeController, STORAGE_KEY } from './controller';
import { ThemeProvider } from './ThemeProvider';
import { ThemeToggle } from './ThemeToggle';
import { useTheme } from './useTheme';

function Probe() {
  const { theme, tokens } = useTheme();
  return <output data-testid="probe">{`${theme} ${tokens.map.water}`}</output>;
}

function renderToggle() {
  const storage = new Map<string, string>();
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
  return { ...utils, storage, controller };
}

describe('ThemeToggle', () => {
  afterEach(() => {
    delete document.documentElement.dataset.theme;
  });

  it('is a labelled group of three pressable buttons', () => {
    renderToggle();
    const group = screen.getByRole('group', { name: 'Colour theme' });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Light' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('switches the theme in place, without remounting the tree', () => {
    const { storage } = renderToggle();
    const probe = screen.getByTestId('probe');
    expect(document.documentElement.dataset.theme).toBe('light');

    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));

    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
    expect(storage.get(STORAGE_KEY)).toBe('dark');
    // Same DOM node: consumers (map, charts) restyle from tokens, nothing reloads.
    expect(screen.getByTestId('probe')).toBe(probe);
    expect(probe).toHaveTextContent('dark #2f4a63');
  });

  it('re-renders consumers on external changes', () => {
    const { controller } = renderToggle();
    act(() => controller.setPreference('dark'));
    expect(screen.getByTestId('probe')).toHaveTextContent('dark');
    expect(screen.getByRole('button', { name: 'Dark' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('useTheme', () => {
  it('requires a ThemeProvider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<Probe />)).toThrow(/ThemeProvider/);
    vi.restoreAllMocks();
  });
});

describe('ThemeToggle cues that survive forced-colors mode', () => {
  afterEach(() => {
    delete document.documentElement.dataset.theme;
  });

  it('shows focus with the shared opaque outline', () => {
    renderToggle();
    for (const button of screen.getAllByRole('button')) {
      expect(button.className).toContain(focusRing);
      expect(button.className).not.toMatch(/(^|\s)outline-none(\s|$)/);
    }
  });

  it('marks the pressed option with a border, not only a fill', () => {
    renderToggle();
    fireEvent.click(screen.getByRole('button', { name: 'Light' }));
    const pressed = screen.getByRole('button', { name: 'Light' });
    expect(pressed.className).toMatch(/aria-pressed:border-b-2/);
    expect(pressed.className).toMatch(/aria-pressed:border-current/);
  });
});

describe('server rendering', () => {
  it('renders the deterministic server snapshot', () => {
    const controller = createThemeController({
      storage: { getItem: () => 'dark', setItem: () => undefined },
      media: null,
      root: null,
    });
    const markup = renderToString(
      <ThemeProvider controller={controller}>
        <Probe />
      </ThemeProvider>,
    );
    expect(markup).toContain('light #b9cde0');
  });
});

describe('ThemeToggle translations', () => {
  it('takes its labels from the i18n dictionary', () => {
    const fr: Record<string, string> = {
      app_theme: 'Thème de couleur',
      app_theme_system: 'Système',
      app_theme_light: 'Clair',
      mx_theme_manager_dark: 'Sombre',
    };
    const controller = createThemeController({ storage: null, media: null, root: null });
    render(
      <I18nContext
        value={{ language: 'fr', requestedLanguage: 'fr', setLanguage: async () => {}, t: (k) => fr[k] ?? k }}
      >
        <ThemeProvider controller={controller}>
          <ThemeToggle />
        </ThemeProvider>
      </I18nContext>,
    );
    expect(screen.getByRole('group', { name: 'Thème de couleur' })).toBeInTheDocument();
    for (const name of ['Système', 'Clair', 'Sombre']) expect(screen.getByRole('button', { name })).toBeInTheDocument();
  });
});
