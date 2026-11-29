// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen } from '@testing-library/react';
import { Direction } from 'radix-ui';
import { useState } from 'react';

import { axeViolations } from '@/test/axe';

import { Splitter, SplitterButtons, type SplitterProps } from './splitter';

function Harness({
  initial = 300,
  dir = 'ltr',
  ...props
}: Partial<SplitterProps> & { initial?: number; dir?: 'ltr' | 'rtl' }) {
  const [value, setValue] = useState(initial);
  return (
    <Direction.Provider dir={dir}>
      <div id="pane">Pane</div>
      <Splitter
        aria-label="Resize views"
        controls="pane"
        side="start"
        min={240}
        max={560}
        step={10}
        value={value}
        onValueChange={setValue}
        {...props}
      />
    </Direction.Provider>
  );
}

const separator = () => screen.getByRole('separator', { name: 'Resize views' });

describe('Splitter', () => {
  it('is a focusable vertical separator exposing its value, range and pane', () => {
    render(<Harness />);
    const sep = separator();
    expect(sep).toHaveAttribute('tabindex', '0');
    expect(sep).toHaveAttribute('aria-orientation', 'vertical');
    expect(sep).toHaveAttribute('aria-valuenow', '300');
    expect(sep).toHaveAttribute('aria-valuemin', '240');
    expect(sep).toHaveAttribute('aria-valuemax', '560');
    expect(sep).toHaveAttribute('aria-controls', 'pane');
  });

  it('moves with the arrow keys, in bigger steps with Shift, and jumps with Home and End', () => {
    render(<Harness />);
    const sep = separator();
    fireEvent.keyDown(sep, { key: 'ArrowRight' });
    expect(sep).toHaveAttribute('aria-valuenow', '310');
    fireEvent.keyDown(sep, { key: 'ArrowLeft' });
    fireEvent.keyDown(sep, { key: 'ArrowLeft' });
    expect(sep).toHaveAttribute('aria-valuenow', '290');
    fireEvent.keyDown(sep, { key: 'ArrowRight', shiftKey: true });
    expect(sep).toHaveAttribute('aria-valuenow', '330');
    fireEvent.keyDown(sep, { key: 'Home' });
    expect(sep).toHaveAttribute('aria-valuenow', '240');
    fireEvent.keyDown(sep, { key: 'ArrowLeft' });
    expect(sep).toHaveAttribute('aria-valuenow', '240');
    fireEvent.keyDown(sep, { key: 'End' });
    expect(sep).toHaveAttribute('aria-valuenow', '560');
    fireEvent.keyDown(sep, { key: 'ArrowRight' });
    expect(sep).toHaveAttribute('aria-valuenow', '560');
  });

  it('grows a pane after it when moved towards the start', () => {
    render(<Harness side="end" />);
    fireEvent.keyDown(separator(), { key: 'ArrowLeft' });
    expect(separator()).toHaveAttribute('aria-valuenow', '310');
  });

  it('follows the reading direction in right-to-left languages', () => {
    render(<Harness dir="rtl" />);
    // The start pane is on the right: moving the splitter left grows it.
    fireEvent.keyDown(separator(), { key: 'ArrowLeft' });
    expect(separator()).toHaveAttribute('aria-valuenow', '310');
  });

  it('ignores other keys', () => {
    const onValueChange = vi.fn();
    render(<Harness onValueChange={onValueChange} />);
    fireEvent.keyDown(separator(), { key: 'a' });
    fireEvent.keyDown(separator(), { key: 'ArrowUp' });
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('follows a pointer drag, within the range', () => {
    render(<Harness />);
    const sep = separator();
    fireEvent.pointerDown(sep, { clientX: 100, pointerId: 1, button: 0 });
    expect(sep).toHaveAttribute('data-dragging');
    fireEvent.pointerMove(sep, { clientX: 150, pointerId: 1 });
    expect(sep).toHaveAttribute('aria-valuenow', '350');
    fireEvent.pointerMove(sep, { clientX: -500, pointerId: 1 });
    expect(sep).toHaveAttribute('aria-valuenow', '240');
    fireEvent.pointerUp(sep, { clientX: -500, pointerId: 1 });
    expect(sep).not.toHaveAttribute('data-dragging');
    fireEvent.pointerMove(sep, { clientX: 400, pointerId: 1 });
    expect(sep).toHaveAttribute('aria-valuenow', '240');
  });

  it('inverts the drag for a pane after it', () => {
    render(<Harness side="end" />);
    const sep = separator();
    fireEvent.pointerDown(sep, { clientX: 100, pointerId: 1, button: 0 });
    fireEvent.pointerMove(sep, { clientX: 60, pointerId: 1 });
    expect(sep).toHaveAttribute('aria-valuenow', '340');
  });

  it('has no axe violations', async () => {
    render(<Harness />);
    expect(await axeViolations()).toEqual([]);
  });
});

function ButtonsHarness({ initial = 300 }: { initial?: number }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <div id="pane" data-testid="pane" style={{ width: value }} />
      <SplitterButtons
        controls="pane"
        value={value}
        min={240}
        max={560}
        step={64}
        onValueChange={setValue}
        narrowerLabel="Make views narrower"
        widerLabel="Make views wider"
      />
    </>
  );
}

describe('SplitterButtons', () => {
  it('resizes by single clicks, the alternative to dragging (WCAG 2.5.7)', () => {
    render(<ButtonsHarness />);
    const wider = screen.getByRole('button', { name: 'Make views wider' });
    const narrower = screen.getByRole('button', { name: 'Make views narrower' });
    expect(wider).toHaveAttribute('aria-controls', 'pane');
    fireEvent.click(wider);
    expect(screen.getByTestId('pane')).toHaveStyle({ width: '364px' });
    fireEvent.click(narrower);
    fireEvent.click(narrower);
    expect(screen.getByTestId('pane')).toHaveStyle({ width: '240px' });
  });

  it('stops at the range ends and disables the button there', () => {
    render(<ButtonsHarness initial={520} />);
    const wider = screen.getByRole('button', { name: 'Make views wider' });
    fireEvent.click(wider);
    expect(screen.getByTestId('pane')).toHaveStyle({ width: '560px' });
    expect(wider).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Make views narrower' })).toBeEnabled();
  });

  it('has no axe violations', async () => {
    render(<ButtonsHarness />);
    expect(await axeViolations()).toEqual([]);
  });
});

describe('Splitter step buttons', () => {
  const steps = { narrower: 'Narrower', wider: 'Wider' };
  const press = (sep: HTMLElement, x: number, y: number, pointerId = 1) =>
    fireEvent.pointerDown(sep, { button: 0, clientX: x, clientY: y, pointerId });
  const release = (sep: HTMLElement, x: number, y: number, pointerId = 1) =>
    fireEvent.pointerUp(sep, { clientX: x, clientY: y, pointerId });

  it('shows them on a tap, not after a drag or a vertical swipe', () => {
    render(<Harness steps={steps} />);
    const sep = separator();
    press(sep, 100, 100);
    release(sep, 100, 100);
    expect(screen.getByRole('button', { name: 'Wider' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Wider' }));
    expect(sep).toHaveAttribute('aria-valuenow', '364');
    press(sep, 100, 100);
    release(sep, 100, 100);
    expect(screen.queryByRole('button', { name: 'Wider' })).toBeNull();
    // A vertical swipe is no tap.
    press(sep, 100, 100);
    fireEvent.pointerMove(sep, { clientX: 100, clientY: 300, pointerId: 1 });
    release(sep, 100, 300);
    expect(screen.queryByRole('button', { name: 'Wider' })).toBeNull();
    // Another pointer's release does not end the gesture.
    press(sep, 100, 100, 1);
    release(sep, 100, 100, 2);
    release(sep, 100, 100, 1);
    expect(screen.getByRole('button', { name: 'Wider' })).toBeInTheDocument();
  });
});
