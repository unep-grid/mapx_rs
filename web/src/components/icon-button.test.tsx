// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen } from '@testing-library/react';
import { Settings } from 'lucide-react';

import { axeViolations } from '@/test/axe';

import { IconButton } from './icon-button';

describe('IconButton', () => {
  it('is named by its label and clickable', () => {
    const onClick = vi.fn();
    render(
      <IconButton aria-label="Settings" onClick={onClick}>
        <Settings />
      </IconButton>,
    );
    const button = screen.getByRole('button', { name: 'Settings' });
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
    expect(button).toHaveAttribute('type', 'button');
  });

  it('requires a label at typecheck time', () => {
    const missing = (
      // @ts-expect-error aria-label is required
      <IconButton>
        <Settings />
      </IconButton>
    );
    expect(missing).toBeTruthy();
  });

  it.each([
    ['sm', 'size-8'],
    ['default', 'size-8'],
    ['lg', 'size-10'],
  ] as const)('size %s is round (%s)', (size, cls) => {
    render(
      <IconButton aria-label={size} size={size}>
        <Settings />
      </IconButton>,
    );
    const btn = screen.getByRole('button', { name: size });
    expect(btn.className).toContain(cls);
    expect(btn.className).toContain('rounded-full');
  });

  it('has no axe violations', async () => {
    render(
      <>
        <IconButton aria-label="Settings">
          <Settings />
        </IconButton>
        <IconButton aria-label="Delete" variant="destructive" disabled>
          <Settings />
        </IconButton>
      </>,
    );
    expect(await axeViolations()).toEqual([]);
  });
});
