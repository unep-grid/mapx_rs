// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen } from '@testing-library/react';

import { ListButton } from './list-button';

describe('ListButton with a reason', () => {
  it('stays focusable, is described by its reason, and does nothing, not even a form submit', () => {
    const submit = vi.fn((e: Event) => e.preventDefault());
    const parent = vi.fn();
    const click = vi.fn();
    render(
      <form onSubmit={(e) => submit(e.nativeEvent)}>
        <div onClick={parent}>
          <ListButton type="submit" reason="Admins" onClick={click}>
            Project configuration
          </ListButton>
        </div>
      </form>,
    );
    const button = screen.getByRole('button', { name: 'Project configuration' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveAccessibleDescription('Admins');
    button.focus();
    expect(button).toHaveFocus();
    fireEvent.click(button);
    expect(click).not.toHaveBeenCalled();
    expect(parent).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });
});
