// SPDX-License-Identifier: GPL-3.0-or-later
import { render, screen } from '@testing-library/react';

import { App } from './App';

describe('App', () => {
  it('renders the product name and a shadcn button', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'MapX' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Get started' })).toHaveAttribute('data-slot', 'button');
  });

  it('offers the theme switch and applies a theme to <html>', () => {
    render(<App />);
    expect(screen.getByRole('group', { name: 'Colour theme' })).toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toMatch(/^(light|dark)$/);
  });
});

describe('App routes', () => {
  it('serves the component gallery at /gallery, in both themes', async () => {
    render(<App pathname="/gallery" />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Component gallery' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Light theme' })).toHaveAttribute('data-theme', 'light');
    expect(screen.getByRole('region', { name: 'Dark theme' })).toHaveAttribute('data-theme', 'dark');
  });
});
