// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { MapContext, type MaplibreMap } from '@/map/context';
import { ProjectsContext, type ProjectsState } from '@/projects/store';
import { sourceEditorStore } from '@/sources/store';
import { createViewFilters } from '@/views/filter-store';
import { createActiveViews, createOpenWindows, ViewsContext, type ViewsState } from '@/views/store';
import type { ViewItem } from '@/views/types';

import { inspectStore } from './inspect-store';
import { MapContextMenu } from './MapContextMenu';

const VIEW_VT = {
  id: 'v1',
  type: 'vt',
  title: { en: 'Mining payments' },
  abstract: {},
  collections: [],
  extent: null,
  vector: {
    source: 'src_mining',
    attribute: 'code',
    attributeType: 'string',
    geometry: 'polygon',
    geometryKnown: true,
    names: ['code'],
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
  for (const w of sourceEditorStore.getSnapshot()) sourceEditorStore.close(w.key);
  vi.restoreAllMocks();
});

describe('MapContextMenu', () => {
  it('opens on right-click and lets editable sources open SourceTableEditor focused on gid', async () => {
    const handlers = new Map<string, (e: unknown) => void>();
    const map = {
      on: vi.fn((ev: string, fn: (e: unknown) => void) => handlers.set(ev, fn)),
      off: vi.fn((ev: string) => handlers.delete(ev)),
      getStyle: () => ({ layers: [{ id: 'mx-view:v1:fill', type: 'fill' }] }),
      getLayer: (id: string) => (id === 'mx-view:v1:fill' ? { id } : undefined),
      queryRenderedFeatures: vi.fn(() => [
        { id: 77, layer: { id: 'mx-view:v1:fill' }, properties: { code: 'ZEA-298' } },
      ]),
    } as unknown as MaplibreMap;

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ canEdit: true, canEditGeometry: false }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const viewsCtx = {
      views: [VIEW_VT],
      status: 'ready',
      active: createActiveViews(['v1']),
      filters: createViewFilters(),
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

    const projectsSnapshot = {
      current: { id: 'p1', title: { en: 'World' } },
    } as unknown as ProjectsState;
    const projectsStore = {
      subscribe: () => () => {},
      getSnapshot: () => projectsSnapshot,
    };

    render(
      <ProjectsContext value={projectsStore as never}>
        <MapContext value={map}>
          <ViewsContext value={viewsCtx as unknown as ViewsState}>
            <MapContextMenu />
          </ViewsContext>
        </MapContext>
      </ProjectsContext>,
    );

    act(() => {
      handlers.get('contextmenu')?.({
        point: { x: 100, y: 80 },
        lngLat: { lng: 29.12345, lat: -1.54321 },
        preventDefault: vi.fn(),
      });
    });

    const editBtn = await waitFor(() =>
      screen.getByRole('menuitem', { name: /Edit vector source \(#77\)/i }),
    );
    expect(screen.getByRole('menuitem', { name: /Edit geometry/i })).toHaveAttribute(
      'aria-disabled',
      'true',
    );

    fireEvent.click(editBtn);
    expect(sourceEditorStore.getSnapshot()).toEqual([
      expect.objectContaining({
        projectId: 'p1',
        sourceId: 'src_mining',
        focusGid: 77,
      }),
    ]);
  });
});
