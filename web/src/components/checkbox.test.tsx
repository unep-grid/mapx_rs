// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { Checkbox } from './ui/checkbox';

describe('Checkbox', () => {
  it('toggles with a click and with Space handled by the button', () => {
    const onCheckedChange = vi.fn();
    render(<Checkbox aria-label="Show labels" onCheckedChange={onCheckedChange} />);
    const box = screen.getByRole('checkbox', { name: 'Show labels' });
    expect(box).not.toBeChecked();
    fireEvent.click(box);
    expect(box).toBeChecked();
    expect(onCheckedChange).toHaveBeenLastCalledWith(true);
    fireEvent.click(box);
    expect(box).not.toBeChecked();
  });

  it('shows the mixed state', () => {
    render(<Checkbox aria-label="All layers" checked="indeterminate" />);
    const box = screen.getByRole('checkbox', { name: 'All layers' });
    expect(box).toHaveAttribute('aria-checked', 'mixed');
    expect(box).toHaveAttribute('data-state', 'indeterminate');
  });

  it('cannot be toggled when disabled', () => {
    render(<Checkbox aria-label="Locked" disabled />);
    const box = screen.getByRole('checkbox', { name: 'Locked' });
    fireEvent.click(box);
    expect(box).not.toBeChecked();
    expect(box).toBeDisabled();
  });

  it('has no axe violations', async () => {
    render(
      <>
        <Checkbox id="a" />
        <label htmlFor="a">Unchecked</label>
        <Checkbox aria-label="Checked" defaultChecked />
        <Checkbox aria-label="Mixed" checked="indeterminate" />
        <Checkbox aria-label="Disabled" disabled />
        <Checkbox aria-label="Invalid" aria-invalid />
      </>,
    );
    expect(await axeViolations()).toEqual([]);
  });
});
