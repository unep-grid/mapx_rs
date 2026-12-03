// SPDX-License-Identifier: GPL-3.0-or-later
import { widgetsChanged } from '../../dashboard/signal';
import { setEngineFactory, type ZartiglEngine, zartiglRegistry } from '../../zartigl/runtime';
import type { ViewItem } from '../types';
import type { DrawContext } from './contract';
import { vz, ZARTIGL_WIDGETS } from './vz';

const view = (zartigl: unknown): ViewItem => ({
  id: 'Z1',
  versionId: '1',
  type: 'vz',
  projectId: 'P',
  modifiedAt: null,
  editable: true,
  metadataCheck: null,
  title: { en: 'Currents' },
  collections: [],
  extent: null,
  isPublic: true,
  ...vz.decode(zartigl === undefined ? {} : { zartigl }),
});

function engine(depth: boolean) {
  return {
    init: vi.fn(async () => undefined),
    update: vi.fn(async () => undefined),
    destroy: vi.fn(),
    suspend: vi.fn(),
    resume: vi.fn(),
    play: vi.fn(async () => undefined),
    pause: vi.fn(),
    stepTime: vi.fn(async () => true),
    on: vi.fn(),
    getTimeMeta: () => ({
      min: 0,
      max: 1,
      size: 2,
      values: [0, 1],
      current: 1,
      granularity: 'day' as const,
    }),
    getDepthMeta: () => ({ values: depth ? [0, -5] : [0], label: 'depth', units: 'm', current: 0 }),
    getLegend: () => ({ type: 'empty' as const }),
    getStyle: () => ({
      palette: 'thermal',
      reversePalette: false,
      renderMode: 'raster' as const,
      particles: {
        density: 0.05,
        speed: 1,
        fade: 0.9,
        grade: 'off' as const,
        backdrop: { enabled: false, source: 'color' as const, color: '#000000', opacity: 0 },
        glow: 0,
        speedShade: 0,
      },
      raster: {
        opacity: 1,
        logScale: false,
        vibrance: 0,
        colorDomain: null,
        alphaFadeLow: 0,
        alphaFadeHigh: 0,
        alphaFadeCurve: 'linear' as const,
      },
    }),
    getPlaybackState: () => ({
      available: false,
      playing: false,
      loop: false,
      stepsPerSecond: 1,
      speeds: [],
    }),
    getCapabilities: () => ({ time: true, depth, playback: false, pointQuery: true }),
    queryTimeSeries: vi.fn(),
    queryDepthProfile: vi.fn(),
  };
}

const ctx = { map: {}, before: 'mx-view:NEXT:fill' } as unknown as DrawContext;
const flush = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => setEngineFactory(null));

describe('vz (zartigl views)', () => {
  it('decodes its layer; without one, it is not drawn and offers no style', () => {
    expect(view({ layer: 'sst' }).zartigl?.layer).toBe('sst');
    const empty = view(undefined);
    expect(empty.zartigl).toBeNull();
    expect(vz.notDrawn?.(empty)).toBe('app_zartigl_no_layer');
    expect(vz.capabilities(empty).has('editStyle')).toBe(false);
    expect(vz.capabilities(view({ layer: 'sst' })).has('editStyle')).toBe(true);
    expect(vz.renderer?.add(empty, ctx)).toBeNull();
  });

  it('opens an engine under the next view and closes it with the view', async () => {
    const e = engine(true);
    const factory = vi.fn(async () => ({ engine: e as unknown as ZartiglEngine, title: null }));
    setEngineFactory(factory);
    const drawn = vz.renderer?.add(view({ layer: 'sst' }), ctx);
    expect(drawn?.layers).toEqual(['mx-view:Z1:zartigl', 'mx-view:Z1:zartigl-wmts']);
    await flush();
    expect(factory).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'mx-view:Z1:zartigl', before: 'mx-view:NEXT:fill' }),
    );
    expect(zartiglRegistry.get('Z1')).not.toBeNull();
    drawn?.dispose?.(false);
    expect(e.destroy).toHaveBeenCalled();
    expect(zartiglRegistry.get('Z1')).toBeNull();
  });

  it('shows the depth and series widgets once the layer says it has them', async () => {
    const v = view({ layer: 'sst' });
    expect(vz.widgets?.(v).map((w) => w.kind)).toEqual([ZARTIGL_WIDGETS.time]);
    setEngineFactory(async () => ({
      engine: engine(true) as unknown as ZartiglEngine,
      title: null,
    }));
    const bumped = vi.fn();
    const off = widgetsChanged.subscribe(bumped);
    const drawn = vz.renderer?.add(v, ctx);
    await flush();
    expect(bumped).toHaveBeenCalled();
    expect(vz.widgets?.(v).map((w) => w.kind)).toEqual([
      ZARTIGL_WIDGETS.time,
      ZARTIGL_WIDGETS.depth,
      ZARTIGL_WIDGETS.series,
    ]);
    off();
    drawn?.dispose?.(false);
  });

  it('applies a new style to the engine drawn; another layer opens a new one', async () => {
    const e = engine(false);
    setEngineFactory(async () => ({ engine: e as unknown as ZartiglEngine, title: null }));
    const v = view({ layer: 'sst' });
    const drawn = vz.renderer?.add(v, ctx);
    await flush();
    const styled = view({ layer: 'sst', style: { palette: 'ice', raster: { opacity: 0.5 } } });
    expect(vz.renderer?.update?.(drawn?.spec, styled)).toBe('applied');
    await flush();
    expect(e.update).toHaveBeenCalledWith({ style: { palette: 'ice', raster: { opacity: 0.5 } } });
    expect(vz.renderer?.update?.(drawn?.spec, view({ layer: 'chl' }))).toBe('all');
    drawn?.dispose?.(false);
  });
});
