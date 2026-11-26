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

describe('Switch in forced-colors mode', () => {
  it('outlines the track and paints the thumb in a system colour, so its position shows', () => {
    render(<Switch aria-label="Terrain" />);
    const track = screen.getByRole('switch', { name: 'Terrain' });
    const thumb = track.querySelector('[data-slot=switch-thumb]');
    expect(track.className).toContain('forced-colors:border-[ButtonText]');
    expect(thumb?.className).toContain('forced-colors:forced-color-adjust-none');
    expect(thumb?.className).toContain('forced-colors:bg-[ButtonText]');
  });
});
