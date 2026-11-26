// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';

import { TooltipProvider } from '@/components/ui/tooltip';
import { axeViolations } from '@/test/axe';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { DEFAULT_LAYOUT, LAYOUT_KEY } from './layout';
import { Shell } from './Shell';

// getStyle: undefined, the style never loads here, so view layers wait (views/map-layers.ts).
const fakeMap = vi.hoisted(() => ({ zoomIn: vi.fn(), zoomOut: vi.fn(), resetNorthPitch: vi.fn(), getStyle: vi.fn(), once: vi.fn(), off: vi.fn() }));

vi.mock('@/map/MapView', () => ({
  default: function FakeMapView({ onMap }: { onMap: (m: unknown) => void }) {
    useEffect(() => {
      onMap(fakeMap);
      return () => onMap(null);
    }, [onMap]);
    return <div data-slot="map" />;
  },
}));

function setNarrow(narrow: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: narrow && query.includes('max-width'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

const renderShell = async () => {
  const view = render(
    <ThemeProvider>
      <TooltipProvider>
        <Shell />
      </TooltipProvider>
    </ThemeProvider>,
  );
  // The lazy map chunk resolves.
  await waitFor(() => expect(screen.getByRole('button', { name: 'Zoom in' })).toBeEnabled());
  return view;
};

const stored = () => JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? 'null');

beforeEach(() => {
  localStorage.clear();
  setNarrow(false);
  vi.clearAllMocks();
});

describe('Shell on wide screens', () => {
  it('shows the menu bar, both side panels, the toolbox and the map', async () => {
    await renderShell();
    expect(document.querySelector('[data-slot="menu-bar"]')).toContainElement(screen.getByRole('heading', { level: 1, name: 'MapX' }));
    expect(screen.getByRole('group', { name: 'Colour theme' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Language' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: "Project's views" })).toBeVisible();
    // The views list (views/ViewsPanel.tsx) fills the left panel.
    expect(await within(screen.getByRole('region', { name: "Project's views" })).findByRole('tree', { name: "Project's views" })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Toolbox' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Controls panel' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toContainElement(document.querySelector('[data-slot="map"]') as HTMLElement);
    // Sheet toggles are for narrow screens only.
    expect(document.querySelector('button[aria-expanded][aria-controls="mx-panel-views"]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Settings' })).toBeNull();
  });

  it('drives the map from the toolbox', async () => {
    await renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset the tilt and orientation of the map' }));
    expect(fakeMap.zoomIn).toHaveBeenCalledOnce();
    expect(fakeMap.zoomOut).toHaveBeenCalledOnce();
    expect(fakeMap.resetNorthPitch).toHaveBeenCalledOnce();
  });

  it('resizes a panel with its splitter and persists the size', async () => {
    await renderShell();
    const sep = screen.getByRole('separator', { name: "Resize Project's views" });
    expect(sep).toHaveAttribute('aria-controls', 'mx-panel-views');
    fireEvent.keyDown(sep, { key: 'ArrowRight' });
    expect(sep).toHaveAttribute('aria-valuenow', String(DEFAULT_LAYOUT.left.size + 16));
    expect(screen.getByRole('region', { name: "Project's views" })).toHaveStyle({ width: `${DEFAULT_LAYOUT.left.size + 16}px` });
    expect(stored()).toMatchObject({ version: 1, left: { size: DEFAULT_LAYOUT.left.size + 16, collapsed: false } });
    // The right splitter grows its panel towards the map (to the left).
    const right = screen.getByRole('separator', { name: 'Resize Toolbox' });
    fireEvent.keyDown(right, { key: 'ArrowLeft' });
    expect(stored().right.size).toBe(DEFAULT_LAYOUT.right.size + 16);
  });

  it('resizes a panel by clicks alone, without dragging', async () => {
    await renderShell();
    fireEvent.click(screen.getByRole('button', { name: "Make Project's views narrower" }));
    expect(stored().left.size).toBe(DEFAULT_LAYOUT.left.size - 64);
    // jsdom is 1024 px wide: at most 36 % = 368 px.
    fireEvent.click(screen.getByRole('button', { name: "Make Project's views wider" }));
    fireEvent.click(screen.getByRole('button', { name: "Make Project's views wider" }));
    expect(stored().left.size).toBe(368);
    expect(screen.getByRole('button', { name: "Make Project's views wider" })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Make Toolbox narrower' }));
    expect(stored().right.size).toBe(DEFAULT_LAYOUT.right.size - 64);
    expect(screen.getByRole('separator', { name: 'Resize Toolbox' })).toHaveAttribute(
      'aria-valuenow',
      String(DEFAULT_LAYOUT.right.size - 64),
    );
  });

  it('collapses a panel from its title, hides its splitter and restores both after a reload', async () => {
    const first = await renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Toolbox' }));
    expect(screen.getByRole('button', { name: 'Toolbox' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('separator', { name: 'Resize Toolbox' })).toBeNull();
    expect(stored().right.collapsed).toBe(true);
    fireEvent.keyDown(screen.getByRole('separator', { name: "Resize Project's views" }), { key: 'End' });
    first.unmount();

    await renderShell();
    expect(screen.getByRole('button', { name: 'Toolbox' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('separator', { name: "Resize Project's views" })).toHaveAttribute(
      'aria-valuenow',
      String(stored().left.size),
    );
  });

  it('has no axe violations', async () => {
    await renderShell();
    expect(await axeViolations()).toEqual([]);
  });
});

describe('Shell on narrow screens', () => {
  beforeEach(() => setNarrow(true));

  it('opens the side panels as sheets, one at a time, from the menu bar', async () => {
    await renderShell();
    const views = screen.getByRole('button', { name: "Project's views" });
    const tools = screen.getByRole('button', { name: 'Toolbox' });
    expect(views).toHaveAttribute('aria-expanded', 'false');
    expect(views).toHaveAttribute('aria-controls', 'mx-panel-views');
    expect(screen.queryByRole('region', { name: "Project's views" })).toBeNull();
    expect(screen.queryByRole('separator')).toBeNull();

    fireEvent.click(views);
    expect(views).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('region', { name: "Project's views" })).toBeVisible();

    fireEvent.click(tools);
    expect(views).toHaveAttribute('aria-expanded', 'false');
    expect(tools).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryByRole('region', { name: "Project's views" })).toBeNull();
    expect(screen.getByRole('region', { name: 'Toolbox' })).toBeVisible();
  });

  it('closes a sheet with its close button or Escape, focus back on its toggle', async () => {
    await renderShell();
    const views = screen.getByRole('button', { name: "Project's views" });
    fireEvent.click(views);
    const sheet = screen.getByRole('region', { name: "Project's views" });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    expect(views).toHaveAttribute('aria-expanded', 'false');
    expect(views).toHaveFocus();

    fireEvent.click(views);
    fireEvent.keyDown(within(screen.getByRole('region', { name: "Project's views" })).getByRole('button', { name: 'Close' }), {
      key: 'Escape',
    });
    expect(views).toHaveAttribute('aria-expanded', 'false');
  });

  it('moves focus into an opened sheet; Escape closes it and returns focus to the toggle', async () => {
    await renderShell();
    const tools = screen.getByRole('button', { name: 'Toolbox' });
    tools.focus();
    fireEvent.click(tools);
    const sheet = screen.getByRole('region', { name: 'Toolbox' });
    await waitFor(() => expect(sheet.parentElement).toHaveFocus());
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(tools).toHaveAttribute('aria-expanded', 'false');
    expect(tools).toHaveFocus();
  });

  it('moves theme and language into a settings popover', async () => {
    await renderShell();
    expect(screen.queryByRole('group', { name: 'Colour theme' })).toBeNull();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    });
    expect(await screen.findByRole('group', { name: 'Colour theme' })).toBeInTheDocument();
  });

  it('has no axe violations with a sheet open', async () => {
    await renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Toolbox' }));
    expect(await axeViolations()).toEqual([]);
  });
});
