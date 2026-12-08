// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TooltipProvider } from '@/components/ui/tooltip';
import { Dashboard } from '@/dashboard/Dashboard';
import { MapContext, type MaplibreMap } from '@/map/context';
import { createViewFilters } from '@/views/filter-store';
import { createActiveViews, createOpenWindows, ViewsContext, type ViewsState } from '@/views/store';
import type { ViewItem } from '@/views/types';

import { FeatureInfo } from './FeatureInfo';
import { CLICK_PIXEL_MARGIN } from './inspect';
import { inspectStore } from './inspect-store';

function makeMap(hits: unknown[]) {
  const handlers = new Map<string, (e: unknown) => void>();
  const canvas = document.createElement('canvas');
  Object.defineProperty(canvas, 'clientWidth', { value: 200 });
  Object.defineProperty(canvas, 'clientHeight', { value: 100 });
  const map = {
    on: vi.fn((ev: string, fn: (e: unknown) => void) => handlers.set(ev, fn)),
    off: vi.fn((ev: string) => handlers.delete(ev)),
    getCanvas: () => canvas,
    getStyle: () => ({ layers: [{ id: 'mx-view:v1:fill', type: 'fill' }] }),
    getLayer: (id: string) => (id === 'mx-view:v1:fill' ? { id } : undefined),
    queryRenderedFeatures: vi.fn(() => hits),
    unproject: vi.fn(([x, y]: [number, number]) => ({ lng: x / 10, lat: y / 10 })),
  };
  return {
    map: map as unknown as MaplibreMap,
    canvas,
    click: (x: number, y: number) => handlers.get('click')?.({ point: { x, y } }),
  };
}

const VIEW_VT = {
  id: 'v1',
  type: 'vt',
  title: { en: 'Mining payments' },
  abstract: {},
  collections: [],
  extent: null,
  vector: {
    source: 'src_1',
    attribute: 'code',
    attributeType: 'string',
    geometry: 'polygon',
    geometryKnown: true,
    names: ['code', 'parties'],
    rules: [],
    nulls: null,
    custom: null,
    hideNulls: false,
    titleLegend: {},
  },
  raster: null,
} as unknown as ViewItem;

afterEach(() => {
  inspectStore.clear();
});

describe('FeatureInfo + Dashboard inspection widget', () => {
  it('opens the dashboard with a DataTable on click and filters features via checkboxes', () => {
    const f = makeMap([
      {
        id: 10,
        layer: { id: 'mx-view:v1:fill' },
        properties: { code: 'ZEA-298', parties: 'Alpha' },
      },
      {
        id: 20,
        layer: { id: 'mx-view:v1:fill' },
        properties: { code: '12433', parties: 'Beta' },
      },
    ]);
    const filters = createViewFilters();
    const active = createActiveViews(['v1']);
    const viewsCtx = {
      views: [VIEW_VT],
      status: 'ready',
      active,
      filters,
      tables: createOpenWindows(),
      meta: createOpenWindows(),
      editors: createOpenWindows(),
      codeEditors: createOpenWindows(),
      styleEditors: createOpenWindows(),
      preview: {
        subscribe: () => () => {},
        getSnapshot: () => new Map(),
        set: () => {},
        clear: () => {},
      },
      order: {
        subscribe: () => () => {},
        getSnapshot: () => [],
        move: () => {},
        reset: () => {},
      },
      list: {
        subscribe: () => () => {},
        getSnapshot: () => ({
          query: '',
          types: [],
          collections: [],
          features: [],
          rights: [],
          sort: 'title',
          desc: false,
        }),
        setQuery: () => {},
        toggleType: () => {},
        toggleCollection: () => {},
        toggleFeature: () => {},
        toggleRight: () => {},
        setSort: () => {},
        reset: () => {},
      },
      refresh: () => {},
      addTemporary: () => false,
      removeTemporary: () => {},
      temporaryIds: new Set(),
      local: {
        subscribe: () => () => {},
        getSnapshot: () => [],
        add: () => '',
        remove: () => {},
        dataOf: async () => null,
      },
    };

    render(
      <TooltipProvider>
        <MapContext value={f.map}>
          <ViewsContext value={viewsCtx as unknown as ViewsState}>
            <FeatureInfo />
            <Dashboard id="dash" />
          </ViewsContext>
        </MapContext>
      </TooltipProvider>,
    );

    act(() => {
      f.click(50, 40);
    });

    expect(f.map.queryRenderedFeatures).toHaveBeenCalledWith(
      [
        [50 - CLICK_PIXEL_MARGIN, 40 - CLICK_PIXEL_MARGIN],
        [50 + CLICK_PIXEL_MARGIN, 40 + CLICK_PIXEL_MARGIN],
      ],
      { layers: ['mx-view:v1:fill'] },
    );

    expect(screen.getByText('Mining payments')).toBeInTheDocument();
    expect(screen.getByText('ZEA-298')).toBeInTheDocument();
    expect(screen.getByText('Beta')).toBeInTheDocument();

    // Checking the first row filters the map to feature id 10.
    const row1 = screen.getByRole('checkbox', { name: 'Select row 1' });
    fireEvent.click(row1);
    expect(filters.get('v1').featureIds).toEqual([10]);

    // Closing the inspection widget clears the feature filter and closes the widget.
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(filters.get('v1').featureIds).toEqual([]);
    expect(screen.queryByText('ZEA-298')).not.toBeInTheDocument();
  });
});
