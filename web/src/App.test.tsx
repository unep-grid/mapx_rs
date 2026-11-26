// SPDX-License-Identifier: GPL-3.0-or-later
import { render, screen } from '@testing-library/react';

import { App } from './App';

describe('App', () => {
  it('renders the product name and a shadcn button', () => {
    render(<App />);
    expect(screen.getByRole('heading', { name: 'MapX' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Get started' })).toHaveAttribute('data-slot', 'button');
  });
});
