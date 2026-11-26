// SPDX-License-Identifier: GPL-3.0-or-later
import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type * as React from 'react';

import { useMap } from '@/map/context';
import { ThemeContext } from '@/theme/context';

import { decodeViews } from './decode';
import { ViewLayers } from './map-layers';
import { loadViews } from './source';
import { type ActiveViews, createActiveViews, ViewsContext, type ViewsState } from './store';
import type { ViewItem } from './types';

export interface ViewsProviderProps {
  children: React.ReactNode;
  /** Source of the rows, untrusted JSON (default: the fixture, see source.ts). */
  load?: () => Promise<unknown>;
}

/** Loads and decodes the views, holds which are active, keeps the map in step. */
export function ViewsProvider({ children, load = loadViews }: ViewsProviderProps) {
  const [views, setViews] = useState<readonly ViewItem[] | null>(null);
  const [active] = useState(() => createActiveViews());

  useEffect(() => {
    let current = true;
    load().then(
      (list) => {
        if (current) setViews(decodeViews(list));
      },
      () => {
        if (current) setViews([]);
      },
    );
    return () => {
      current = false;
    };
  }, [load]);

  const value = useMemo<ViewsState>(() => ({ views, active }), [views, active]);
  return (
    <ViewsContext value={value}>
      <ViewLayersSync views={views} active={active} />
      {children}
    </ViewsContext>
  );
}

/** Placeholder layers of the active views on the shared map (map-layers.ts). */
function ViewLayersSync({ views, active }: { views: readonly ViewItem[] | null; active: ActiveViews }) {
  const map = useMap();
  const controller = useContext(ThemeContext);
  const ids = useSyncExternalStore(active.subscribe, active.getSnapshot);
  const layers = useRef<ViewLayers | null>(null);

  useEffect(() => {
    if (!map || !controller) return;
    const l = new ViewLayers(map, controller.getState().tokens.chart);
    layers.current = l;
    const unsubscribe = controller.subscribe(({ tokens }) => l.recolour(tokens.chart));
    return () => {
      unsubscribe();
      l.dispose();
      if (layers.current === l) layers.current = null;
    };
  }, [map, controller]);

  useEffect(() => {
    if (!views) return;
    const byId = new Map(views.map((v) => [v.id, v]));
    layers.current?.sync(ids.flatMap((id) => byId.get(id) ?? []));
  }, [map, controller, views, ids]);

  return null;
}
