// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { Input } from './ui/input';

describe('Input', () => {
  it('takes a value and reports changes', () => {
    const onChange = vi.fn();
    render(
      <label>
        Name
        <Input onChange={onChange} />
      </label>,
    );
    const input = screen.getByRole('textbox', { name: 'Name' });
    fireEvent.change(input, { target: { value: 'Lake Geneva' } });
    expect(onChange).toHaveBeenCalledOnce();
    expect(input).toHaveValue('Lake Geneva');
    expect(input).toHaveAttribute('data-slot', 'input');
  });

  it('exposes disabled and invalid states', () => {
    render(
      <>
        <Input aria-label="Disabled" disabled />
        <Input aria-label="Invalid" aria-invalid />
      </>,
    );
    expect(screen.getByRole('textbox', { name: 'Disabled' })).toBeDisabled();
    const invalid = screen.getByRole('textbox', { name: 'Invalid' });
    expect(invalid).toBeInvalid();
    expect(invalid.className).toContain('aria-invalid:border-destructive');
  });

  it('has no axe violations', async () => {
    render(
      <>
        <label htmlFor="q">Search</label>
        <Input id="q" type="search" placeholder="Layer name" />
        <Input aria-label="Disabled" disabled />
        <Input aria-label="Invalid" aria-invalid />
      </>,
    );
    expect(await axeViolations()).toEqual([]);
  });
});
