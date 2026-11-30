// SPDX-License-Identifier: GPL-3.0-or-later
import { render, screen } from '@testing-library/react';

import { App } from './App';

// MapLibre needs WebGL; the shell's map is tested in web/src/map/ and e2e.
vi.mock('@/map/MapView', () => ({ default: () => <div data-slot="map" /> }));

describe('App', () => {
  it('renders the map shell at /', async () => {
    render(<App pathname="/" />);
    // No project API in unit tests: the header reads MapX until a project opens.
    expect(screen.getByRole('heading', { level: 1, name: 'MapX' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Map controls' })).toBeInTheDocument();
    expect(await screen.findByText('', { selector: '[data-slot="map"]' })).toBeInTheDocument();
  });

  it('offers the theme switch and applies a theme to <html>', () => {
    render(<App pathname="/" />);
    expect(screen.getByRole('button', { name: 'Toggle dark theme' })).toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toMatch(/^(light|dark)$/);
  });
});

describe('App routes', () => {
  it('serves the MapX UI Gallery at /gallery, its contact sheet in both themes', async () => {
    window.location.hash = 'sheet';
    render(<App pathname="/gallery" />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Contact sheet' }, { timeout: 5000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Color light' })).toHaveAttribute(
      'data-theme',
      'light',
    );
    expect(screen.getByRole('region', { name: 'Color dark' })).toHaveAttribute(
      'data-theme',
      'dark',
    );
  });
});
