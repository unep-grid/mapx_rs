// SPDX-License-Identifier: GPL-3.0-or-later
import { act, render, screen } from '@testing-library/react';
import { StrictMode } from 'react';

import { createThemeController } from '@/theme/controller';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { themes } from '@/theme/tokens';

import { DEFAULT_VIEW } from './hash';
import MapView from './MapView';
import { mapPaint } from './style';

const fake = vi.hoisted(() => {
  type Handler = (e?: unknown) => void;
  class FakeMap {
    static instances: FakeMap[] = [];
    static fail = false;
    options: Record<string, unknown>;
    handlers = new Map<string, Handler[]>();
    canvas = document.createElement('canvas');
    center = { lng: 0, lat: 0 };
    zoom = 0;
    setPaintProperty = vi.fn();
    setStyle = vi.fn();
    jumpTo = vi.fn();
    remove = vi.fn();
    constructor(options: Record<string, unknown>) {
      if (FakeMap.fail) throw new Error('Failed to initialize WebGL');
      this.options = options;
      FakeMap.instances.push(this);
    }
    on(type: string, fn: Handler) {
      this.handlers.set(type, [...(this.handlers.get(type) ?? []), fn]);
      return this;
    }
    once(type: string, fn: Handler) {
      return this.on(type, fn);
    }
    fire(type: string) {
      for (const fn of this.handlers.get(type) ?? []) fn();
    }
    getCanvas() {
      return this.canvas;
    }
    getCenter() {
      return this.center;
    }
    getZoom() {
      return this.zoom;
    }
    getBearing() {
      return 0;
    }
    getPitch() {
      return 0;
    }
  }
  // Handlers by protocol, kept across tests (registration happens once per page).
  const handlers = new Map<string, unknown>();
  return { FakeMap, addProtocol: vi.fn(), setWorkerUrl: vi.fn(), handlers };
});

vi.mock('maplibre-gl', () => ({
  Map: fake.FakeMap,
  addProtocol: (name: string, handler: unknown) => {
    fake.handlers.set(name, handler);
    fake.addProtocol(name, handler);
  },
  setWorkerUrl: fake.setWorkerUrl,
}));
vi.mock('maplibre-gl/dist/maplibre-gl-worker.mjs?url', () => ({ default: '/worker.mjs' }));
vi.mock('pmtiles', () => ({
  Protocol: class {
    // No archive: every request fails, as with a missing file.
    tile = vi.fn(async () => {
      throw new Error('missing archive');
    });
  },
}));

const controller = () => createThemeController({ storage: null, media: null, root: null });

function renderMap(ctl = controller(), onMap = vi.fn()) {
  const view = render(
    <ThemeProvider controller={ctl}>
      <MapView onMap={onMap} />
    </ThemeProvider>,
  );
  return { ...view, ctl, onMap };
}

function last() {
  const map = fake.FakeMap.instances.at(-1);
  if (!map) throw new Error('no map created');
  return map;
}

beforeEach(() => {
  fake.FakeMap.instances = [];
  fake.FakeMap.fail = false;
  window.history.replaceState(null, '', '/');
});

describe('MapView', () => {
  it('creates one map at the position of the URL hash, with the basemap protocols', async () => {
    window.history.replaceState(null, '', '/#map=4/10.5/-20.25/30/15');
    const { onMap } = renderMap();
    await act(async () => {});
    expect(fake.FakeMap.instances).toHaveLength(1);
    expect(last().options).toMatchObject({ center: [-20.25, 10.5], zoom: 4, bearing: 30, pitch: 15, attributionControl: false });
    expect(onMap).toHaveBeenCalledWith(last());
    expect(fake.setWorkerUrl).toHaveBeenCalledWith('/worker.mjs');
    expect(fake.addProtocol.mock.calls.map((c) => c[0])).toEqual(['pmtiles', 'mapx-glyphs']);
    expect(last().getCanvas()).toHaveAttribute('aria-label', 'Map');
    expect(window.__mapx_map).toBe(last());
  });

  it('starts at the default view when the hash is invalid', () => {
    window.history.replaceState(null, '', '/#map=99/1/2');
    renderMap();
    const { lng, lat, zoom } = DEFAULT_VIEW;
    expect(last().options).toMatchObject({ center: [lng, lat], zoom });
  });

  it('writes the position into the hash after a move, keeping the path', () => {
    window.history.replaceState(null, '', '/?a=1#view=x');
    renderMap();
    const map = last();
    map.center = { lng: 6.1432, lat: 46.2044 };
    map.zoom = 12;
    map.fire('moveend');
    expect(window.location.search).toBe('?a=1');
    expect(window.location.hash).toBe('#view=x&map=12/46.2044/6.1432');
  });

  it('jumps to a position typed into the hash', () => {
    renderMap();
    window.history.replaceState(null, '', '/#map=5/1/2');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(last().jumpTo).toHaveBeenCalledWith({ center: [2, 1], zoom: 5, bearing: 0, pitch: 0 });
  });

  it('recolours the existing layers on a theme switch, without a new style or map', () => {
    const { ctl } = renderMap();
    const map = last();
    expect((map.options.style as { layers: { id: string; paint?: object }[] }).layers[0]?.paint).toEqual({
      'background-color': themes.light.map.land,
    });
    // Before the style is in, nothing is applied yet.
    act(() => ctl.setPreference('dark'));
    expect(map.setPaintProperty).not.toHaveBeenCalled();
    map.fire('style.load');
    const dark = mapPaint(themes.dark.map).map((p) => [p.layer, p.property, p.value]);
    expect(map.setPaintProperty.mock.calls).toEqual(dark);
    map.setPaintProperty.mockClear();
    act(() => ctl.setPreference('light'));
    expect(map.setPaintProperty.mock.calls).toEqual(mapPaint(themes.light.map).map((p) => [p.layer, p.property, p.value]));
    expect(map.setStyle).not.toHaveBeenCalled();
    expect(fake.FakeMap.instances).toHaveLength(1);
  });

  it('removes the map and its listeners on unmount', () => {
    const { unmount, onMap, ctl } = renderMap();
    const map = last();
    map.fire('style.load');
    unmount();
    expect(map.remove).toHaveBeenCalledOnce();
    expect(onMap).toHaveBeenLastCalledWith(null);
    expect(window.__mapx_map).toBeUndefined();
    map.setPaintProperty.mockClear();
    ctl.setPreference('dark');
    expect(map.setPaintProperty).not.toHaveBeenCalled();
  });

  it('shows a message instead of the map without WebGL', async () => {
    fake.FakeMap.fail = true;
    const { onMap } = renderMap();
    expect(await screen.findByRole('alert')).toHaveTextContent('WebGL');
    expect(onMap).not.toHaveBeenCalled();
  });

  it('credits OpenStreetMap and Protomaps', () => {
    renderMap();
    expect(screen.getByRole('link', { name: '© OpenStreetMap contributors' })).toHaveAttribute(
      'href',
      'https://www.openstreetmap.org/copyright',
    );
    expect(screen.getByRole('link', { name: 'Protomaps' })).toBeInTheDocument();
  });

  describe('basemap status', () => {
    type Handler = (req: { url: string; type?: string }, abort: AbortController) => Promise<unknown>;
    const pmtiles = (): Handler => {
      const handler = fake.handlers.get('pmtiles');
      if (!handler) throw new Error('pmtiles protocol not registered');
      return handler as Handler;
    };
    const requestArchive = () =>
      act(async () => {
        await pmtiles()({ url: 'pmtiles://http://h/basemap/world.pmtiles', type: 'json' }, new AbortController());
      });
    const wrapper = (container: HTMLElement) => container.querySelector('[data-basemap]');

    it('marks a missing archive on the live map', async () => {
      const { container } = renderMap();
      await requestArchive();
      expect(wrapper(container)).toHaveAttribute('data-basemap', 'missing');
    });

    it('is not reported to a view whose map failed to construct', async () => {
      fake.FakeMap.fail = true;
      const { container } = renderMap();
      await screen.findByRole('alert');
      await requestArchive();
      expect(wrapper(container)).toHaveAttribute('data-basemap', 'loading');
    });

    it('is dropped after unmount', async () => {
      const { unmount } = renderMap();
      unmount();
      await expect(requestArchive()).resolves.toBeUndefined();
    });

    it('reaches the remounted view under StrictMode', async () => {
      const { container } = render(
        <StrictMode>
          <ThemeProvider controller={controller()}>
            <MapView onMap={vi.fn()} />
          </ThemeProvider>
        </StrictMode>,
      );
      // StrictMode mounts, unmounts and mounts again: two maps, the first removed.
      expect(fake.FakeMap.instances).toHaveLength(2);
      expect(fake.FakeMap.instances[0]?.remove).toHaveBeenCalledOnce();
      await requestArchive();
      expect(wrapper(container)).toHaveAttribute('data-basemap', 'missing');
    });
  });
});
