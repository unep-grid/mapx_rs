// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { Button } from './ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './ui/tooltip';

function Example() {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="outline">Zoom in</Button>
      </TooltipTrigger>
      <TooltipContent>Zoom in (+)</TooltipContent>
    </Tooltip>
  );
}

describe('Tooltip', () => {
  it('uses the enclosing provider instead of its own', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Example />)).toThrow(/TooltipProvider/);
    vi.restoreAllMocks();
  });

  it('shows on keyboard focus, describes the trigger and hides on Escape', () => {
    render(<Example />, { wrapper: TooltipProvider });
    const trigger = screen.getByRole('button', { name: 'Zoom in' });
    act(() => trigger.focus());
    const tip = screen.getByRole('tooltip');
    expect(tip).toHaveTextContent('Zoom in (+)');
    expect(trigger).toHaveAttribute('aria-describedby', tip.id);
    fireEvent.keyDown(document.activeElement ?? trigger, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('has no axe violations when shown', async () => {
    render(<Example />, { wrapper: TooltipProvider });
    act(() => screen.getByRole('button', { name: 'Zoom in' }).focus());
    expect(await axeViolations()).toEqual([]);
  });
});
