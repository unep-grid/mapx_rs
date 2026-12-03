// SPDX-License-Identifier: GPL-3.0-or-later
// Picking a point on the map for a widget (a series at a place): one pick
// at a time. While it waits, the cursor is a crosshair and the next click
// (or Enter on the focused map: its centre) gives the point to the widget;
// the feature popup stays shut for that click (FeatureInfo asks
// `isPicking`). Escape, the same widget again or another pick cancels it.

export interface PickedPoint {
  lng: number;
  lat: number;
}

/** The map methods used here (MapLibre's Map is assignable). */
export interface PickMap {
  on(type: 'click', listener: (e: { lngLat: PickedPoint }) => void): unknown;
  off(type: 'click', listener: (e: { lngLat: PickedPoint }) => void): unknown;
  getCanvas(): HTMLCanvasElement;
  getCenter(): PickedPoint;
}

interface Pending {
  owner: string;
  done: () => void;
}

let pending: Pending | null = null;
const listeners = new Set<() => void>();
const changed = () => {
  for (const l of listeners) l();
};

export const mapPick = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** The widget waiting for a point, or null. */
  getSnapshot: (): string | null => pending?.owner ?? null,
};

/** Whether a widget waits for the point of this click. */
export const isPicking = (): boolean => pending !== null;

/** Stops the pick of `owner` (any pick without one). */
export function stopPick(owner?: string): void {
  if (!pending || (owner !== undefined && pending.owner !== owner)) return;
  pending.done();
}

/** Waits for a point on `map` for `owner`; the next pick or `stopPick` cancels it. */
export function startPick(map: PickMap, owner: string, onPick: (p: PickedPoint) => void): void {
  stopPick();
  const canvas = map.getCanvas();
  const cursor = canvas.style.cursor;
  const finish = () => {
    map.off('click', onClick);
    canvas.removeEventListener('keydown', onEnter);
    window.removeEventListener('keydown', onEscape);
    canvas.style.cursor = cursor;
    if (pending === self) {
      // After the other listeners of this click: the popup still sees the pick.
      queueMicrotask(() => {
        if (pending === self) {
          pending = null;
          changed();
        }
      });
    }
  };
  const give = (p: PickedPoint) => {
    finish();
    onPick({ lng: p.lng, lat: p.lat });
  };
  const onClick = (e: { lngLat: PickedPoint }) => give(e.lngLat);
  const onEnter = (e: KeyboardEvent) => {
    if (e.key === 'Enter') give(map.getCenter());
  };
  const onEscape = (e: KeyboardEvent) => {
    if (e.key === 'Escape') finish();
  };
  const self: Pending = { owner, done: finish };
  pending = self;
  map.on('click', onClick);
  canvas.addEventListener('keydown', onEnter);
  window.addEventListener('keydown', onEscape);
  canvas.style.cursor = 'crosshair';
  changed();
}
