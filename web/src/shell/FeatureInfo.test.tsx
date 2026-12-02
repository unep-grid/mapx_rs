// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';

import { MapContext, type MaplibreMap } from '@/map/context';
import { createActiveViews, ViewsContext } from '@/views/store';
import { createViewFilters } from '@/views/filter-store';
import { createOpenWindows, createStylePreviews, createTemporaryViews } from '@/views/store';
import { createLocalViews } from '@/local-views/store';
import { createListStore } from '@/views/list-store';
import type { ViewItem } from '@/views/types';

import { FeatureInfo } from './FeatureInfo';
import { attributes } from './inspect';

const VIEWS: ViewItem[] = [
  {
    id: 'A',
    versionId: '1',
    type: 'vt',
    title: { en: 'Mangroves', fr: 'Mangroves FR' },
    collections: [],
    extent: null,
    isPublic: true,
    vector: null,
    raster: null,
    projectId: null,
    modifiedAt: null,
    editable: false,
    metadataCheck: null,
  },
  {
    id: 'B',
    versionId: '1',
    type: 'rt',
    title: { en: 'Rivers' },
    collections: [],
    extent: null,
    isPublic: true,
    vector: null,
    raster: null,
    projectId: null,
    modifiedAt: null,
    editable: false,
    metadataCheck: null,
  },
];

function fakeMap() {
  const handlers = new Map<string, (e: { point: { x: number; y: number } }) => void>();
  const canvas = document.createElement('canvas');
  Object.defineProperty(canvas, 'clientWidth', { value: 200 });
  Object.defineProperty(canvas, 'clientHeight', { value: 100 });
  const map = {
    on: (type: string, fn: (e: { point: { x: number; y: number } }) => void) =>
      void handlers.set(type, fn),
    off: (type: string) => void handlers.delete(type),
    getCanvas: () => canvas,
    getLayer: (id: string) => (id.startsWith('mx-view-fill:') ? { id } : undefined),
    queryRenderedFeatures: vi.fn((point: [number, number], opts: { layers: string[] }) =>
      opts.layers[0] === 'mx-view-fill:A' && point[0] === 10
        ? [{ properties: { id: 'A', area: '12 km²' } }]
        : [],
    ),
  };
  return {
    map,
    canvas,
    click: (x: number, y: number) => handlers.get('click')?.({ point: { x, y } }),
    handlers,
  };
}

function setup() {
  const f = fakeMap();
  const active = createActiveViews();
  const wrap = (children: ReactNode) => (
    <MapContext value={f.map as unknown as MaplibreMap}>
      <ViewsContext
        value={{
          views: VIEWS,
          error: false,
          project: null,
          filters: createViewFilters(),
          table: createOpenWindows(),
          metadata: createOpenWindows(),
          list: createListStore(null),
          temporary: createTemporaryViews(),
          local: createLocalViews(null),
          active,
          reload: () => {},
          editors: createOpenWindows(),
          codeEditors: createOpenWindows(),
          styleEditors: createOpenWindows(),
          stylePreviews: createStylePreviews(),
        }}>
        {children}
      </ViewsContext>
    </MapContext>
  );
  const view = render(wrap(<FeatureInfo />));
  return { ...f, active, view };
}

describe('FeatureInfo', () => {
  it('drops the internal id from attributes', () => {
    expect(attributes({ id: 'x', a: 'b', n: 2 })).toEqual([
      ['a', 'b'],
      ['n', '2'],
    ]);
  });

  it('opens on a map click with one block per active view: values or no value', () => {
    const f = setup();
    act(() => f.click(10, 5));
    expect(screen.queryByRole('region')).toBeNull(); // no active view: nothing to show
    act(() => {
      f.active.toggle('A');
      f.active.toggle('B');
    });
    act(() => f.click(10, 5));
    expect(f.map.queryRenderedFeatures).toHaveBeenCalledWith([10, 5], {
      layers: ['mx-view-fill:A'],
    });
    const popup = screen.getByRole('region', { name: 'Feature information' });
    expect(popup).toHaveTextContent('Mangroves');
    expect(popup).toHaveTextContent('12 km²');
    expect(popup).toHaveTextContent('Rivers');
    expect(popup).toHaveTextContent('[ No value ]');
  });

  it('inspects the map centre with Enter on the focused map', () => {
    const f = setup();
    act(() => f.active.toggle('B'));
    fireEvent.keyDown(f.canvas, { key: 'Enter' });
    expect(f.map.queryRenderedFeatures).toHaveBeenCalledWith([100, 50], {
      layers: ['mx-view-fill:B'],
    });
    expect(screen.getByRole('region', { name: 'Feature information' })).toHaveTextContent('Rivers');
  });

  it('follows the active views live, closes when none is left, and on Escape', () => {
    const f = setup();
    act(() => {
      f.active.toggle('A');
      f.active.toggle('B');
    });
    act(() => f.click(10, 5));
    act(() => f.active.toggle('B'));
    expect(screen.getByRole('region')).not.toHaveTextContent('Rivers');
    act(() => f.active.toggle('A'));
    expect(screen.queryByRole('region')).toBeNull();
    act(() => f.active.toggle('A'));
    act(() => f.click(10, 5));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('removes its listeners on unmount', () => {
    const f = setup();
    f.view.unmount();
    expect(f.handlers.size).toBe(0);
  });
});
