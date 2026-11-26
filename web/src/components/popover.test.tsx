// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { Button } from './ui/button';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';

function Example() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline">Legend</Button>
      </PopoverTrigger>
      <PopoverContent aria-label="Legend">
        <p>Forest cover, 2020</p>
        <button type="button">Inside</button>
      </PopoverContent>
    </Popover>
  );
}

describe('Popover', () => {
  it('opens on click, focuses its content and closes on Escape', async () => {
    render(<Example />);
    const trigger = screen.getByRole('button', { name: 'Legend' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const dialog = screen.getByRole('dialog', { name: 'Legend' });
    expect(dialog).toHaveTextContent('Forest cover, 2020');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('has no axe violations when open', async () => {
    render(<Example />);
    fireEvent.click(screen.getByRole('button', { name: 'Legend' }));
    expect(await axeViolations()).toEqual([]);
  });
});
