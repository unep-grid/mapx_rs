// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { Button } from './ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from './ui/dialog';

function Example() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button>Share</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Share view</DialogTitle>
          <DialogDescription>Anyone with the link can open this view.</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Cancel</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

describe('Dialog', () => {
  it('opens as a named, described modal dialog and closes with its close button', async () => {
    render(<Example />);
    const trigger = screen.getByRole('button', { name: 'Share' });
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: 'Share view' });
    expect(dialog).toHaveAccessibleDescription('Anyone with the link can open this view.');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('caps its height to the viewport and scrolls inside', () => {
    render(<Example />);
    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    const cls = screen.getByRole('dialog').className;
    expect(cls).toContain('max-h-[calc(100dvh-2rem)]');
    expect(cls).toContain('overflow-y-auto');
  });

  it('closes on Escape', () => {
    render(<Example />);
    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('blurs what is behind without tinting it, as MapX does', () => {
    render(<Example />);
    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    const overlay = document.querySelector('[data-slot="dialog-overlay"]');
    expect(overlay?.className).toContain('backdrop-blur-[2px]');
    expect(overlay?.className).not.toMatch(/\bbg-|opacity-/);
  });

  it('has no axe violations when open', async () => {
    render(<Example />);
    fireEvent.click(screen.getByRole('button', { name: 'Share' }));
    expect(await axeViolations()).toEqual([]);
  });
});
