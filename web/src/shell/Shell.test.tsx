// SPDX-License-Identifier: GPL-3.0-or-later
// The shell of board 05: side panel with handle, tabs, login and language;
// map controls with handle; notifications; layout persistence; narrow sheet.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';

import { AppProviders } from '@/app-providers';
import { project, projectStore } from '@/test/projects';
import { createSession } from '@/auth/session';
import { axeViolations } from '@/test/axe';

import { DEFAULT_LAYOUT, LAYOUT_KEY } from './layout';
import { Shell } from './Shell';

// getStyle: undefined, the style never loads here, so view layers wait (views/map-layers.ts).
const fake = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  let state = {
    themeId: 'color_light',
    language: 'en',
    boundary: 'un',
    satellite: false,
    hillshade: true,
    terrain: false,
    globe: false,
    mask: true,
  };
  const style = {
    getState: () => state,
    subscribe: (fn: () => void) => {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
    setGlobe: vi.fn((on: boolean) => {
      state = { ...state, globe: on };
      for (const l of listeners) l();
    }),
    setSatellite: vi.fn(),
    setTerrain: vi.fn(),
    setBoundaryType: vi.fn(),
    setCountryHighlight: vi.fn(),
  };
  const map = {
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    resetNorthPitch: vi.fn(),
    easeTo: vi.fn(),
    jumpTo: vi.fn(),
    stop: vi.fn(),
    fitBounds: vi.fn(),
    setMaxBounds: vi.fn(),
    getBearing: () => 10,
    getStyle: vi.fn(),
    getLayer: vi.fn(),
    queryRenderedFeatures: vi.fn(() => []),
    getCanvas: () => document.createElement('canvas'),
    on: vi.fn(),
    once: vi.fn(),
    off: vi.fn(),
  };
  return { map, style, mounts: { count: 0 }, reset: () => (state = { ...state, globe: false }) };
});

vi.mock('@/map/MapView', () => ({
  default: function FakeMapView({ onMap }: { onMap: (m: unknown, s: unknown) => void }) {
    useEffect(() => {
      fake.mounts.count += 1;
      onMap(fake.map, fake.style);
      return () => onMap(null, null);
    }, [onMap]);
    return <div data-slot="map" />;
  },
}));

/** A session the API reports as signed out. */
const signedOut = () => createSession(() => Promise.resolve(Response.json({ user: null })));

function setNarrow(narrow: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: narrow && query.includes('max-width'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

/** The open project of the shell tests: its title heads the side panel. */
const homeStore = () => projectStore([project('HOME', { title: { en: 'Home' } })]);

const renderShell = async () => {
  const projects = await homeStore();
  const view = render(
    <AppProviders session={signedOut()} projects={projects}>
      <Shell />
    </AppProviders>,
  );
  // The lazy map chunk resolves.
  await waitFor(() => expect(document.querySelector('[data-slot="map"]')).not.toBeNull());
  return view;
};

const stored = () => JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? 'null');
const panel = () => screen.queryByRole('region', { name: 'Home' });

beforeEach(() => {
  localStorage.clear();
  setNarrow(false);
  vi.clearAllMocks();
  fake.reset();
});

describe('Shell on wide screens', () => {
  it('shows the side panel (project, login, language, three tabs) and the map controls', async () => {
    await renderShell();
    const side = panel();
    expect(side).toBeInTheDocument();
    expect(
      within(side as HTMLElement).getByRole('heading', { level: 1, name: 'Home' }),
    ).toHaveClass('uppercase');
    expect(within(side as HTMLElement).getByRole('button', { name: 'Login' })).toBeInTheDocument();
    expect(
      within(side as HTMLElement).getByRole('combobox', { name: 'Language' }),
    ).toBeInTheDocument();
    const tabs = within(side as HTMLElement)
      .getAllByRole('tab')
      .map((t) => t.textContent);
    expect(tabs).toEqual(["Project's views", 'Toolbox', 'Catalog']);
    const controls = screen.getByRole('group', { name: 'Map controls' });
    for (const name of [
      'Zoom in',
      'Zoom out',
      'Toggle dark theme',
      'Toggle water theme',
      'Use globe mode',
      'About',
    ]) {
      expect(within(controls).getByRole('button', { name })).toBeInTheDocument();
    }
    // Label in name: the accessible name is the visible placeholder text.
    const search = screen.getByRole('searchbox', {
      name: 'Filter views within current project...',
    });
    expect(search).toHaveAttribute('placeholder', search.getAttribute('aria-label'));
  });

  it('drives the map and its style from the controls', async () => {
    await renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(fake.map.zoomIn).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Rotate the map to the right' }));
    expect(fake.map.easeTo).toHaveBeenCalledWith({ bearing: 40 });
    const globe = screen.getByRole('button', { name: 'Use globe mode' });
    expect(globe).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(globe);
    expect(fake.style.setGlobe).toHaveBeenCalledWith(true);
    expect(globe).toHaveAttribute('aria-pressed', 'true');
  });

  it('hides and shows each panel with its handle, and persists it', async () => {
    const { unmount } = await renderShell();
    const main = screen.getByRole('button', { name: 'Main panel' });
    expect(main).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(main);
    expect(panel()).toBeNull();
    expect(main).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByRole('button', { name: 'Controls panel' }));
    expect(screen.queryByRole('group', { name: 'Map controls' })).toBeNull();
    expect(stored()).toMatchObject({
      version: 2,
      panel: { open: false },
      controls: { open: false },
    });
    unmount();
    const projects = await homeStore();
    render(
      <AppProviders session={signedOut()} projects={projects}>
        <Shell />
      </AppProviders>,
    );
    expect(panel()).toBeNull();
    expect(screen.queryByRole('group', { name: 'Map controls' })).toBeNull();
  });

  it('resizes the side panel with its splitter, persists it, and resets it from the toolbox', async () => {
    await renderShell();
    const splitter = screen.getByRole('separator', { name: /Resize/ });
    expect(splitter).toHaveAttribute('aria-valuenow', String(DEFAULT_LAYOUT.panel.width));
    fireEvent.keyDown(splitter, { key: 'ArrowRight' });
    await waitFor(() => expect(stored().panel.width).toBeGreaterThan(DEFAULT_LAYOUT.panel.width));
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Toolbox' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reset default panel sizes' }));
    await waitFor(() => expect(stored().panel.width).toBe(DEFAULT_LAYOUT.panel.width));
  });

  it('offers the theme choice, system included, in the toolbox', async () => {
    await renderShell();
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Toolbox' }));
    const select = await screen.findByRole('combobox', { name: 'Theme' });
    fireEvent.click(select);
    fireEvent.click(screen.getByRole('option', { name: 'Water dark' }));
    expect(document.documentElement.dataset.mxTheme).toBe('water_dark');
    fireEvent.click(select);
    fireEvent.click(screen.getByRole('option', { name: 'Follow the system' }));
    expect(document.documentElement.dataset.mxTheme).toBe('color_light');
  });

  it('opens the notification panel from the bell', async () => {
    await renderShell();
    const bell = screen.getByRole('button', { name: 'Notifications' });
    fireEvent.click(bell);
    expect(screen.getByRole('region', { name: 'Notifications' })).toHaveTextContent(
      'No notifications',
    );
    expect(bell).toHaveAttribute('aria-expanded', 'true');
  });

  it('has no axe violations', async () => {
    const { container } = await renderShell();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('Shell on narrow screens', () => {
  it('starts with the panel closed and opens it as a full sheet', async () => {
    setNarrow(true);
    await renderShell();
    expect(panel()).toBeNull();
    expect(screen.queryByRole('group', { name: 'Map controls' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Controls panel' }));
    expect(screen.getByRole('group', { name: 'Map controls' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Main panel' }));
    expect(panel()).toBeInTheDocument();
    expect(screen.queryByRole('separator')).toBeNull();
  });
});

describe('Shell and the map', () => {
  it('creates the map once: shell state changes never re-create it', async () => {
    fake.mounts.count = 0;
    await renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Controls panel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Controls panel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Main panel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }));
    expect(fake.mounts.count).toBe(1);
  });
});

describe('Shell sheet and Escape', () => {
  it('closes the narrow sheet with Escape and returns focus to its handle', async () => {
    setNarrow(true);
    await renderShell();
    const handle = screen.getByRole('button', { name: 'Main panel' });
    fireEvent.click(handle);
    fireEvent.keyDown(screen.getByRole('tab', { name: 'Toolbox' }), { key: 'Escape' });
    expect(panel()).toBeNull();
    expect(handle).toHaveFocus();
  });
  it('leaves the sheet open when Escape closes a popover inside it', async () => {
    setNarrow(true);
    await renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Main panel' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Filters/ }));
    const filters = await screen.findByRole('dialog', { name: 'Filters' });
    fireEvent.keyDown(within(filters).getAllByRole('checkbox')[0] as HTMLElement, {
      key: 'Escape',
    });
    expect(panel()).not.toBeNull();
  });
});

describe('Shell sheet covering the map', () => {
  it('makes the chrome under an open sheet inert, and frees it when closed', async () => {
    setNarrow(true);
    await renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Controls panel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Main panel' }));
    const controls = screen.getByRole('button', { name: 'Controls panel', hidden: true });
    expect(controls.closest('[inert]')).not.toBeNull();
    expect(document.querySelector('main')).toHaveAttribute('inert');
    fireEvent.click(screen.getByRole('button', { name: 'Main panel' }));
    expect(document.querySelector('main')).not.toHaveAttribute('inert');
  });
});
