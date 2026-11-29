// SPDX-License-Identifier: GPL-3.0-or-later
// MapView wires the MapX style (tested in mapx-style.test.ts) to one map:
// one map per mount, theme and language forwarded in place, URL hash,
// attribution, cleanup, and a message without WebGL.
import { act, render, screen } from '@testing-library/react';
import { type ReactNode, StrictMode } from 'react';

import { I18nContext, type I18n } from '@/i18n/context';
import type { Language } from '@/i18n/languages';
import { translate } from '@/i18n/translate';
import { createThemeController } from '@/theme/controller';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { DEFAULT_VIEW } from './hash';
import MapView from './MapView';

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
    fire(type: string, e?: unknown) {
      for (const fn of this.handlers.get(type) ?? []) fn(e);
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
  class FakeStyle {
    static instances: FakeStyle[] = [];
    options: Record<string, unknown>;
    attachMap = vi.fn(async () => {});
    detachMap = vi.fn();
    setTheme = vi.fn(() => true);
    setLanguage = vi.fn();
    satellite = false;
    listeners = new Set<() => void>();
    getState = () => ({ satellite: this.satellite });
    subscribe = (fn: () => void) => {
      this.listeners.add(fn);
      return () => void this.listeners.delete(fn);
    };
    setSatellite(on: boolean) {
      this.satellite = on;
      for (const l of this.listeners) l();
    }
    constructor(options: Record<string, unknown>) {
      this.options = options;
      FakeStyle.instances.push(this);
    }
    getStyle() {
      return {
        version: 8,
        sources: {
          a: {
            type: 'vector',
            attribution:
              "<a href='https://openstreetmap.org/about'>© OpenStreetMap contributors</a>",
          },
          b: {
            type: 'vector',
            attribution: "<a href='https://www.un.org/geospatial/'>© UN Geospatial</a>",
          },
          satellite: {
            type: 'raster',
            attribution: "<a href='https://s2maps.eu'>© Sentinel-2/EOX</a>",
          },
        },
        layers: [],
      };
    }
  }
  return { FakeMap, FakeStyle, setWorkerUrl: vi.fn(), registerPmtiles: vi.fn() };
});

vi.mock('maplibre-gl', () => ({
  Map: fake.FakeMap,
  setWorkerUrl: fake.setWorkerUrl,
  addProtocol: () => {},
}));
vi.mock('maplibre-gl/dist/maplibre-gl-worker.mjs?url', () => ({ default: '/worker.mjs' }));
vi.mock('@/mapx-style/protocol', () => ({ registerPmtilesProtocol: fake.registerPmtiles }));
vi.mock('@/mapx-style/MapxStyle', () => ({
  MapxStyle: fake.FakeStyle,
  isExpectedDemMiss: () => false,
}));

const controller = () => createThemeController({ storage: null, media: null, root: null });

function i18n(language: Language): I18n {
  return {
    language,
    requestedLanguage: language,
    setLanguage: async () => {},
    t: (k, p) => translate(k, {}, p),
  };
}

function Providers({
  ctl,
  language,
  children,
}: {
  ctl: ReturnType<typeof controller>;
  language: Language;
  children: ReactNode;
}) {
  return (
    <I18nContext value={i18n(language)}>
      <ThemeProvider controller={ctl}>{children}</ThemeProvider>
    </I18nContext>
  );
}

function renderMap(opts: { language?: Language; strict?: boolean } = {}) {
  const ctl = controller();
  const onMap = vi.fn();
  const tree = (language: Language) => (
    <Providers ctl={ctl} language={language}>
      <MapView onMap={onMap} />
    </Providers>
  );
  const view = render(
    opts.strict ? (
      <StrictMode>{tree(opts.language ?? 'en')}</StrictMode>
    ) : (
      tree(opts.language ?? 'en')
    ),
  );
  return { ...view, ctl, onMap, setLanguage: (l: Language) => view.rerender(tree(l)) };
}

function lastMap() {
  const m = fake.FakeMap.instances.at(-1);
  if (!m) throw new Error('no map created');
  return m;
}
function lastStyle() {
  const s = fake.FakeStyle.instances.at(-1);
  if (!s) throw new Error('no style created');
  return s;
}

beforeEach(() => {
  fake.FakeMap.instances = [];
  fake.FakeStyle.instances = [];
  fake.FakeMap.fail = false;
  window.history.replaceState(null, '', '/');
});

describe('MapView', () => {
  it('creates one map with the MapX style, at the position of the URL hash', async () => {
    window.history.replaceState(null, '', '/#map=4/10.5/-20.25/30/15');
    const { onMap } = renderMap({ language: 'fr' });
    await act(async () => {});
    expect(fake.FakeMap.instances).toHaveLength(1);
    expect(lastMap().options).toMatchObject({
      center: [-20.25, 10.5],
      zoom: 4,
      bearing: 30,
      pitch: 15,
      attributionControl: false,
    });
    expect(lastStyle().options).toMatchObject({ base: 'https://api.mapx.org/s3', language: 'fr' });
    expect((lastStyle().options.theme as { id: string }).id).toBe('color_light');
    expect(lastStyle().attachMap).toHaveBeenCalledWith(lastMap());
    expect(onMap).toHaveBeenCalledWith(lastMap(), lastStyle());
    expect(fake.setWorkerUrl).toHaveBeenCalledWith('/worker.mjs');
    expect(fake.registerPmtiles).toHaveBeenCalled();
    expect(lastMap().getCanvas()).toHaveAttribute('aria-label', 'Map');
    expect(window.__mapx_map).toBe(lastMap());
  });

  it('starts at the default view when the hash is invalid', () => {
    window.history.replaceState(null, '', '/#map=99/1/2');
    renderMap();
    const { lng, lat, zoom } = DEFAULT_VIEW;
    expect(lastMap().options).toMatchObject({ center: [lng, lat], zoom });
  });

  it('writes the position into the hash after a move, keeping path and query', () => {
    window.history.replaceState(null, '', '/?a=1#view=x');
    renderMap();
    const map = lastMap();
    map.center = { lng: 6.1432, lat: 46.2044 };
    map.zoom = 12;
    map.fire('moveend');
    expect(window.location.pathname + window.location.search).toBe('/?a=1');
    expect(window.location.hash).toContain('map=12/46.2044/6.1432');
    expect(window.location.hash).toContain('view=x');
  });

  it('jumps to a position typed into the hash', () => {
    renderMap();
    window.history.replaceState(null, '', '/#map=5/1/2');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(lastMap().jumpTo).toHaveBeenCalledWith({
      center: [2, 1],
      zoom: 5,
      bearing: 0,
      pitch: 0,
    });
  });

  it('restyles the same map on a theme switch, never with a new style or map', () => {
    const { ctl } = renderMap();
    act(() => ctl.toggle('dark'));
    expect(lastStyle().setTheme).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: 'color_dark' }),
    );
    expect(fake.FakeMap.instances).toHaveLength(1);
    expect(lastMap().setStyle).not.toHaveBeenCalled();
  });

  it('follows the interface language with the map labels', () => {
    const { setLanguage } = renderMap();
    setLanguage('ar');
    expect(lastStyle().setLanguage).toHaveBeenLastCalledWith('ar');
    expect(fake.FakeMap.instances).toHaveLength(1);
  });

  it('credits MapX and the style sources as text and links', async () => {
    renderMap();
    await act(async () => {});
    const line = document.querySelector('[data-slot="map-attribution"]');
    expect(line).toHaveTextContent(
      '© UNEP/GRID MapX | © OpenStreetMap contributors | © UN Geospatial',
    );
    expect(screen.getByRole('link', { name: '© UN Geospatial' })).toHaveAttribute(
      'href',
      'https://www.un.org/geospatial/',
    );
  });

  it('credits the satellite imagery only while it is shown', async () => {
    renderMap();
    await act(async () => {});
    const line = () => document.querySelector('[data-slot="map-attribution"]')?.textContent ?? '';
    expect(line()).not.toContain('EOX');
    act(() => lastStyle().setSatellite(true));
    expect(line()).toContain('© Sentinel-2/EOX');
    act(() => lastStyle().setSatellite(false));
    expect(line()).not.toContain('EOX');
  });

  it('detaches the style and removes the map and listeners on unmount', () => {
    const { unmount, onMap } = renderMap();
    const map = lastMap();
    const style = lastStyle();
    unmount();
    expect(style.detachMap).toHaveBeenCalled();
    expect(map.remove).toHaveBeenCalled();
    expect(onMap).toHaveBeenLastCalledWith(null, null);
    expect(window.__mapx_map).toBeUndefined();
    window.history.replaceState(null, '', '/#map=5/1/2');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    expect(map.jumpTo).not.toHaveBeenCalled();
  });

  it('keeps exactly one live map under StrictMode', () => {
    renderMap({ strict: true });
    const live = fake.FakeMap.instances.filter((m) => m.remove.mock.calls.length === 0);
    expect(live).toHaveLength(1);
    expect(window.__mapx_map).toBe(live[0]);
  });

  it('shows a message instead of the map without WebGL', async () => {
    fake.FakeMap.fail = true;
    const { onMap } = renderMap();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(onMap).not.toHaveBeenCalled();
  });
});
