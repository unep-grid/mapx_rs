// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen } from '@testing-library/react';

import { dismissToast, getToasts, toast, TOAST_LIMIT, TOAST_REMOVE_DELAY } from '@/lib/toast';
import { axeViolations } from '@/test/axe';

import { Toaster } from './toaster';

afterEach(() => {
  act(() => dismissToast());
  vi.useRealTimers();
});

describe('toast()', () => {
  it('queues toasts with unique ids and keeps the newest ones', () => {
    vi.useFakeTimers();
    act(() => vi.advanceTimersByTime(TOAST_REMOVE_DELAY));
    const ids = Array.from({ length: TOAST_LIMIT + 1 }, (_, i) => toast({ title: `T${i}` }));
    expect(new Set(ids).size).toBe(ids.length);
    expect(getToasts().map((t) => t.title)).toEqual(ids.slice(1).map((_, i) => `T${i + 1}`));
  });

  it('closes, then unmounts after the exit delay', () => {
    vi.useFakeTimers();
    act(() => vi.advanceTimersByTime(TOAST_REMOVE_DELAY));
    const id = toast({ title: 'Saved' });
    dismissToast(id);
    expect(getToasts().find((t) => t.id === id)?.open).toBe(false);
    vi.advanceTimersByTime(TOAST_REMOVE_DELAY);
    expect(getToasts().find((t) => t.id === id)).toBeUndefined();
  });
});

describe('Toaster', () => {
  it('announces a toast with its title, description and action, and closes it', () => {
    const onUndo = vi.fn();
    render(<Toaster />);
    act(() => {
      toast({
        title: 'Layer removed',
        description: 'Forest cover',
        action: { label: 'Undo', altText: 'Undo removing the layer', onClick: onUndo },
      });
    });
    expect(screen.getByText('Layer removed')).toBeInTheDocument();
    expect(screen.getByText('Forest cover')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledOnce();
    act(() => toast({ title: 'Saved' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' }).at(-1) as HTMLElement);
    expect(getToasts().find((t) => t.title === 'Saved')?.open).toBe(false);
  });

  it('labels the notification region', () => {
    render(<Toaster />);
    expect(screen.getByRole('region', { name: /^Notifications/ })).toBeInTheDocument();
  });

  it('has no axe violations with a default and a destructive toast', async () => {
    render(<Toaster />);
    act(() => {
      toast({ title: 'Saved' });
      toast({
        title: 'Upload failed',
        description: 'The file is too large.',
        variant: 'destructive',
      });
    });
    expect(await axeViolations()).toEqual([]);
  });
});
