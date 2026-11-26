// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { Switch } from './ui/switch';

describe('Switch', () => {
  it('is a switch that flips on click', () => {
    const onCheckedChange = vi.fn();
    render(<Switch aria-label="Terrain" onCheckedChange={onCheckedChange} />);
    const sw = screen.getByRole('switch', { name: 'Terrain' });
    expect(sw).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it('ignores clicks when disabled', () => {
    render(<Switch aria-label="Off" disabled />);
    const sw = screen.getByRole('switch', { name: 'Off' });
    fireEvent.click(sw);
    expect(sw).toHaveAttribute('aria-checked', 'false');
  });

  it('has no axe violations', async () => {
    render(
      <>
        <Switch id="s" defaultChecked />
        <label htmlFor="s">On</label>
        <Switch aria-label="Off" />
        <Switch aria-label="Disabled" disabled />
      </>,
    );
    expect(await axeViolations()).toEqual([]);
  });
});
