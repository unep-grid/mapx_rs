// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';

import { clampRect } from '@/lib/window-rect';
import { axeViolations } from '@/test/axe';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { FloatingWindow } from './floating-window';

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <ThemeProvider>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      {open && (
        <FloatingWindow
          title="Table"
          onClose={() => setOpen(false)}
          initial={{ x: 100, y: 100, width: 400, height: 300 }}
          footer={<span>footer</span>}>
          <p>Body</p>
        </FloatingWindow>
      )}
    </ThemeProvider>
  );
}

const box = (el: HTMLElement) => ({
  x: parseFloat(el.style.left),
  y: parseFloat(el.style.top),
  w: parseFloat(el.style.width),
  h: parseFloat(el.style.height),
});

describe('clampRect', () => {
  it('keeps a window inside the viewport, 15 px from its edges, at least its minimum size', () => {
    expect(clampRect({ x: -50, y: 900, width: 2000, height: 100 }, 1000, 800, 320, 200)).toEqual({
      x: 15,
      y: 585,
      width: 970,
      height: 200,
    });
    expect(clampRect({ x: 100, y: 100, width: 400, height: 300 }, 1000, 800, 320, 200)).toEqual({
      x: 100,
      y: 100,
      width: 400,
      height: 300,
    });
    // A viewport smaller than the minimum: the window fits it anyway.
    expect(clampRect({ x: 15, y: 15, width: 900, height: 600 }, 320, 180, 360, 240)).toEqual({
      x: 15,
      y: 15,
      width: 290,
      height: 150,
    });
  });
});

describe('FloatingWindow', () => {
  beforeAll(() => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
  });

  it('moves and resizes with the arrow keys, maximizes and restores, closes with Escape and gives focus back', async () => {
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open' });
    act(() => opener.focus());
    fireEvent.click(opener);
    const win = screen.getByRole('dialog', { name: 'Table' });
    expect(win).toHaveAttribute('aria-modal', 'false');
    expect(win).toHaveFocus();
    expect(box(win)).toEqual({ x: 100, y: 100, w: 400, h: 300 });

    const move = screen.getByRole('button', { name: /Move the window/ });
    fireEvent.keyDown(move, { key: 'ArrowRight' });
    fireEvent.keyDown(move, { key: 'ArrowDown', shiftKey: true });
    expect(box(win)).toMatchObject({ x: 110, y: 150 });

    const grip = screen.getByRole('button', { name: /Resize the window/ });
    fireEvent.keyDown(grip, { key: 'ArrowRight' });
    fireEvent.keyDown(grip, { key: 'ArrowUp' });
    expect(box(win)).toMatchObject({ w: 410, h: 290 });

    const max = screen.getByRole('button', { name: 'Maximize' });
    fireEvent.click(max);
    expect(max).toHaveAttribute('aria-pressed', 'true');
    expect(box(win)).toEqual({ x: 15, y: 15, w: 1170, h: 870 });
    fireEvent.click(max);
    expect(box(win)).toEqual({ x: 110, y: 150, w: 410, h: 290 });

    expect(await axeViolations(win)).toEqual([]);
    fireEvent.keyDown(win, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(opener).toHaveFocus();
  });

  it('snaps to the left or right half, back to its place when pressed again, and follows the viewport', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    const win = screen.getByRole('dialog', { name: 'Table' });
    const left = screen.getByRole('button', { name: 'Left half of the screen' });
    const right = screen.getByRole('button', { name: 'Right half of the screen' });
    const max = screen.getByRole('button', { name: 'Maximize' });
    // Halves of 1200 × 900, 15 px margins and a 15 px gap between them.
    fireEvent.click(left);
    expect(left).toHaveAttribute('aria-pressed', 'true');
    expect(box(win)).toEqual({ x: 15, y: 15, w: 577.5, h: 870 });
    fireEvent.click(right);
    expect(left).toHaveAttribute('aria-pressed', 'false');
    expect(right).toHaveAttribute('aria-pressed', 'true');
    expect(box(win)).toEqual({ x: 607.5, y: 15, w: 577.5, h: 870 });
    // Another layout, then off: the place before the first one.
    fireEvent.click(max);
    expect(right).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(max);
    expect(box(win)).toEqual({ x: 100, y: 100, w: 400, h: 300 });
    // The viewport changes: a snapped window keeps its half.
    fireEvent.click(right);
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1000 });
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(box(win)).toEqual({ x: 507.5, y: 15, w: 477.5, h: 870 });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 });
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    // Moved by hand: free again, at its snapped size.
    const move = screen.getByRole('button', { name: /Move the window/ });
    fireEvent.keyDown(move, { key: 'ArrowLeft', shiftKey: true });
    expect(right).toHaveAttribute('aria-pressed', 'false');
    expect(box(win)).toEqual({ x: 557.5, y: 15, w: 577.5, h: 870 });
  });

  it('keeps its layout when a move changes nothing, and halves never overlap on a narrow screen', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    const win = screen.getByRole('dialog', { name: 'Table' });
    const max = screen.getByRole('button', { name: 'Maximize' });
    fireEvent.click(max);
    // Maximized: no room to move; still maximized, its place kept.
    fireEvent.keyDown(screen.getByRole('button', { name: /Move the window/ }), {
      key: 'ArrowRight',
    });
    expect(max).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(max);
    expect(box(win)).toEqual({ x: 100, y: 100, w: 400, h: 300 });
    // 600 px wide: each half is 277.5 px, under the 320 px minimum.
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 600 });
    fireEvent.click(screen.getByRole('button', { name: 'Left half of the screen' }));
    expect(box(win)).toMatchObject({ x: 15, w: 277.5 });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1200 });
  });

  it('moves with the pointer by its title bar', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    const win = screen.getByRole('dialog', { name: 'Table' });
    const move = screen.getByRole('button', { name: /Move the window/ });
    move.setPointerCapture = () => {};
    fireEvent.pointerDown(move, { button: 0, clientX: 200, clientY: 120, pointerId: 1 });
    fireEvent.pointerMove(move, { clientX: 260, clientY: 180, pointerId: 1 });
    fireEvent.pointerUp(move, { pointerId: 1 });
    expect(box(win)).toMatchObject({ x: 160, y: 160 });
    // A second pointer does not take over the drag.
    fireEvent.pointerDown(move, { button: 0, clientX: 200, clientY: 120, pointerId: 2 });
    fireEvent.pointerMove(move, { clientX: 300, clientY: 300, pointerId: 3 });
    expect(box(win)).toMatchObject({ x: 160, y: 160 });
  });

  it('offers step buttons to a single pointer: a click on a handle shows them', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    const win = screen.getByRole('dialog', { name: 'Table' });
    const grip = screen.getByRole('button', { name: /Resize the window/ });
    fireEvent.click(grip);
    expect(grip).toHaveAttribute('aria-expanded', 'true');
    const pad = screen.getByRole('group', { name: /Resize the window/ });
    fireEvent.click(within(pad).getByRole('button', { name: 'Right' }));
    fireEvent.click(within(pad).getByRole('button', { name: 'Down' }));
    expect(box(win)).toMatchObject({ w: 410, h: 310 });
    fireEvent.click(grip);
    expect(screen.queryByRole('group', { name: /Resize the window/ })).toBeNull();
  });
});

describe('several windows', () => {
  function Two({ request, second = true }: { request: number; second?: boolean }) {
    const rect = { x: 100, y: 100, width: 400, height: 300 };
    return (
      <ThemeProvider>
        <FloatingWindow title="First" onClose={() => {}} initial={rect} focusRequest={request}>
          <button type="button">In first</button>
        </FloatingWindow>
        {second && (
          <FloatingWindow title="Second" onClose={() => {}} initial={rect}>
            <button type="button">In second</button>
          </FloatingWindow>
        )}
      </ThemeProvider>
    );
  }
  const z = (name: string) => Number(screen.getByRole('dialog', { name }).style.zIndex);

  it('opens the next one aside and above; the one used comes to the front', () => {
    // Opened one after the other, as from the app.
    const view = render(<Two request={0} second={false} />);
    view.rerender(<Two request={0} />);
    const first = screen.getByRole('dialog', { name: 'First' });
    const second = screen.getByRole('dialog', { name: 'Second' });
    expect(box(second).x - box(first).x).toBe(24);
    expect(z('Second')).toBeGreaterThan(z('First'));
    fireEvent.pointerDown(within(first).getByRole('button', { name: 'In first' }));
    expect(z('First')).toBeGreaterThan(z('Second'));
    act(() => within(second).getByRole('button', { name: 'In second' }).focus());
    expect(z('Second')).toBeGreaterThan(z('First'));
    // The same item opened again: its window to the front, focused.
    view.rerender(<Two request={1} />);
    expect(z('First')).toBeGreaterThan(z('Second'));
    expect(first).toHaveFocus();
    // Every window stays under menus and popovers (z-50).
    expect(Math.max(z('First'), z('Second'))).toBeLessThan(50);
  });
});
