// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';

import { axeViolations } from '@/test/axe';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { ConfirmDialog } from './confirm-dialog';

function Harness({
  destructive = true,
  onConfirm = vi.fn(),
}: {
  destructive?: boolean;
  onConfirm?: () => void;
}) {
  const [open, setOpen] = useState(true);
  return (
    <ThemeProvider>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Unsaved changes"
        description="Your edits will be lost if you close this window."
        cancelLabel="Keep editing"
        confirmLabel="Close without saving"
        destructive={destructive}
        onConfirm={() => {
          onConfirm();
          setOpen(false);
        }}
      />
    </ThemeProvider>
  );
}

describe('ConfirmDialog', () => {
  it('focuses the safe Cancel button first when destructive and fires onConfirm', async () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    expect(screen.getByRole('alertdialog', { name: 'Unsaved changes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep editing' })).toHaveFocus();
    expect(await axeViolations()).toEqual([]);

    fireEvent.click(screen.getByRole('button', { name: 'Close without saving' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('closes without confirming when Cancel is clicked', () => {
    const onConfirm = vi.fn();
    render(<Harness onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});
