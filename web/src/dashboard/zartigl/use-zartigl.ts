// SPDX-License-Identifier: GPL-3.0-or-later
// The zartigl handle of a view and its snapshot, for its widgets; null
// while the view is not drawn.
import { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react';

import { type ZartiglHandle, type ZartiglSnapshot, zartiglRegistry } from '../../zartigl/runtime';

const none = () => () => undefined;
const nothing = () => null;

export function useZartigl(viewId: string): {
  handle: ZartiglHandle | null;
  snapshot: ZartiglSnapshot | null;
} {
  useSyncExternalStore(zartiglRegistry.subscribe, zartiglRegistry.getVersion);
  const handle = zartiglRegistry.get(viewId);
  const snapshot = useSyncExternalStore(handle?.subscribe ?? none, handle?.getSnapshot ?? nothing);
  return { handle, snapshot };
}

/**
 * Asks the engine for a step without piling requests while a slider is
 * dragged: one at a time, the latest asked waiting for its turn.
 */
export function useLatest<T>(run: (value: T) => Promise<void>): (value: T) => void {
  const busy = useRef(false);
  const next = useRef<{ value: T } | null>(null);
  const runRef = useRef(run);
  useLayoutEffect(() => {
    runRef.current = run;
  });
  return useCallback((value: T) => {
    next.current = { value };
    if (busy.current) return;
    busy.current = true;
    void (async () => {
      while (next.current) {
        const { value: v } = next.current;
        next.current = null;
        try {
          await runRef.current(v);
        } catch {
          // The engine reports its failures in its status.
        }
      }
      busy.current = false;
    })();
  }, []);
}
