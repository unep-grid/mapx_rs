// SPDX-License-Identifier: GPL-3.0-or-later
import { isPicking, mapPick, type PickedPoint, type PickMap, startPick, stopPick } from './pick';

function fakeMap() {
  const clicks = new Set<(e: { lngLat: PickedPoint }) => void>();
  const canvas = document.createElement('canvas');
  const map: PickMap = {
    on: (_t, l) => clicks.add(l),
    off: (_t, l) => clicks.delete(l),
    getCanvas: () => canvas,
    getCenter: () => ({ lng: 5, lat: 6 }),
  };
  const click = (lng: number, lat: number) => {
    for (const l of [...clicks]) l({ lngLat: { lng, lat } });
  };
  return { map, canvas, click, clicks };
}

const tick = () => new Promise((r) => queueMicrotask(() => r(null)));

describe('map pick', () => {
  it('gives the next click to the widget, then ends after the other listeners of that click', async () => {
    const { map, canvas, click, clicks } = fakeMap();
    const got = vi.fn();
    startPick(map, 'series:V', got);
    expect(mapPick.getSnapshot()).toBe('series:V');
    expect(canvas.style.cursor).toBe('crosshair');
    click(1, 2);
    expect(got).toHaveBeenCalledWith({ lng: 1, lat: 2 });
    // Still picking for the popup's listener of the same click.
    expect(isPicking()).toBe(true);
    await tick();
    expect(isPicking()).toBe(false);
    expect(clicks.size).toBe(0);
    expect(canvas.style.cursor).toBe('');
  });

  it('takes the centre with Enter on the map, and stops with Escape or another pick', async () => {
    const { map, canvas } = fakeMap();
    const got = vi.fn();
    startPick(map, 'a', got);
    canvas.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(got).toHaveBeenCalledWith({ lng: 5, lat: 6 });
    await tick();

    startPick(map, 'a', got);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await tick();
    expect(isPicking()).toBe(false);

    const first = vi.fn();
    startPick(map, 'a', first);
    startPick(map, 'b', got);
    await tick();
    expect(mapPick.getSnapshot()).toBe('b');
    stopPick('a');
    expect(mapPick.getSnapshot()).toBe('b');
    stopPick('b');
    await tick();
    expect(mapPick.getSnapshot()).toBeNull();
    expect(first).not.toHaveBeenCalled();
  });
});
