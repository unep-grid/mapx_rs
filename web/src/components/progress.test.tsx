// SPDX-License-Identifier: GPL-3.0-or-later
import { render, screen } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { Progress } from './progress';

describe('Progress', () => {
  it('renders a determinate progress bar clamped to 0..100', async () => {
    const { rerender } = render(<Progress value={42.4} label="Uploading layer" />);
    const bar = screen.getByRole('progressbar', { name: 'Uploading layer' });
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '100');
    expect(bar).toHaveAttribute('aria-valuenow', '42');
    expect(await axeViolations()).toEqual([]);

    rerender(<Progress value={140} label="Uploading layer" />);
    expect(bar).toHaveAttribute('aria-valuenow', '100');
  });

  it('omits aria-valuenow when indeterminate', async () => {
    render(<Progress value={null} label="Importing source" />);
    const bar = screen.getByRole('progressbar', { name: 'Importing source' });
    expect(bar).not.toHaveAttribute('aria-valuenow');
    expect(await axeViolations()).toEqual([]);
  });
});
