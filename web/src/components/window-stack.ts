// SPDX-License-Identifier: GPL-3.0-or-later
// The order of the open windows (docs/design.md, "Windows"): independent
// windows, as in a desktop app. The window used last (pointer down or
// focus inside) is drawn above the others; a new window opens above them,
// shifted from the last one opened so it never hides it exactly. Menus and
// popovers (z-50) stay above every window.
import { useCallback, useLayoutEffect, useState, useSyncExternalStore } from 'react';

/** Windows draw between z-30 and z-49. */
const BASE = 30;
const LAYERS = 19;
/** Cascade: each new window moves this much from the last, in a cycle. */
export const CASCADE_STEP = 24;
const CASCADE_CYCLE = 8;

let order: readonly string[] = [];
const listeners = new Set<() => void>();
const emit = () => {
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Puts `id` on top (adds it when new). */
export function raiseWindow(id: string): void {
  if (order[order.length - 1] === id) return;
  order = [...order.filter((x) => x !== id), id];
  emit();
}

export function removeWindow(id: string): void {
  if (!order.includes(id)) return;
  order = order.filter((x) => x !== id);
  emit();
}

/** The open windows, bottom first (tests). */
export const windowOrder = (): readonly string[] => order;

/**
 * The layer of window `id` while it is mounted: its z-index, a function
 * raising it, and its cascade offset (px), fixed when it opens.
 */
export function useWindowLayer(id: string): { z: number; raise: () => void; offset: number } {
  // Shifted by the windows already open, so it never hides the last one exactly.
  const [offset] = useState(() => (order.length % CASCADE_CYCLE) * CASCADE_STEP);
  useLayoutEffect(() => {
    raiseWindow(id);
    return () => removeWindow(id);
  }, [id]);
  const index = useSyncExternalStore(
    subscribe,
    () => order.indexOf(id),
    () => -1,
  );
  const raise = useCallback(() => raiseWindow(id), [id]);
  return { z: BASE + Math.min(Math.max(index, 0), LAYERS), raise, offset };
}
