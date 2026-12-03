// SPDX-License-Identifier: GPL-3.0-or-later
import type { ZartiglUpdate } from '@fxi/zartigl';
import type { Map as MaplibreMap } from 'maplibre-gl';

import {
  closeZartigl,
  type EngineFactory,
  layerIdOf,
  openZartigl,
  setEngineFactory,
  type ZartiglEngine,
  zartiglRegistry,
} from './runtime';
import type { ZartiglSpec } from './spec';

const SPEC: ZartiglSpec = {
  layer: 'sst',
  source: 'auto',
  timeRange: null,
  time: null,
  depth: null,
  geoVideo: {},
  style: {},
};

/** An engine whose events the test fires. */
function fakeEngine() {
  const handlers = new Map<string, ((...a: never[]) => void)[]>();
  let current = 2;
  const engine = {
    init: vi.fn(async () => undefined),
    update: vi.fn<(u: ZartiglUpdate) => Promise<void>>(async () => undefined),
    destroy: vi.fn(),
    suspend: vi.fn(),
    resume: vi.fn(),
    play: vi.fn(async () => undefined),
    pause: vi.fn(),
    stepTime: vi.fn(async (o: -1 | 1) => {
      current += o;
      return true;
    }),
    on(event: string, h: (...a: never[]) => void) {
      handlers.set(event, [...(handlers.get(event) ?? []), h]);
      return engine;
    },
    getTimeMeta: () => ({
      min: 0,
      max: 3,
      size: 4,
      values: [0, 1, 2, 3],
      current,
      granularity: 'day' as const,
    }),
    getDepthMeta: () => ({ values: [0, -10, -50], label: 'depth', units: 'm', current: 0 }),
    getLegend: () => ({ type: 'gradient' as const, palette: 'thermal', min: 0, max: 30 }),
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
      available: true,
      playing: false,
      loop: true,
      stepsPerSecond: 4,
      speeds: [1, 2, 4],
    }),
    getSource: (): { id: string; type: 'geovideo' | 'zarr' } => ({ id: 'video', type: 'geovideo' }),
    getCapabilities: () => ({ time: true, depth: true, playback: true, pointQuery: true }),
    queryTimeSeries: vi.fn(async () => ({ longitude: 1, latitude: 2, points: [] })),
    queryDepthProfile: vi.fn(async () => ({ longitude: 1, latitude: 2, points: [] })),
  };
  const fire = (event: string, ...args: unknown[]) =>
    handlers.get(event)?.forEach((h) => (h as (...a: unknown[]) => void)(...args));
  return { engine, fire };
}

const MAP = {} as MaplibreMap;
const flush = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => setEngineFactory(null));

describe('zartigl runtime', () => {
  it('opens a handle per view, with its axes, playback and title once loaded', async () => {
    const { engine } = fakeEngine();
    const factory: EngineFactory = vi.fn(async () => ({
      engine: engine as ZartiglEngine,
      title: { en: 'Sea surface temperature' },
    }));
    setEngineFactory(factory);
    const before = zartiglRegistry.getVersion();
    const h = openZartigl('V1', { map: MAP, before: 'next', spec: SPEC });
    expect(zartiglRegistry.get('V1')).toBe(h);
    expect(zartiglRegistry.getVersion()).toBe(before + 1);
    expect(h.getSnapshot().phase).toBe('loading');
    await flush();
    expect(factory).toHaveBeenCalledWith({
      id: layerIdOf('V1'),
      map: MAP,
      before: 'next',
      spec: SPEC,
    });
    const s = h.getSnapshot();
    expect(s.title).toEqual({ en: 'Sea surface temperature' });
    expect(s.time).toEqual({ values: [0, 1, 2, 3], current: 2, granularity: 'day' });
    expect(s.depth).toEqual({ values: [0, -10, -50], current: 0, units: 'm', locked: false });
    expect(s.playback?.speeds).toEqual([1, 2, 4]);
    expect(s.pointQuery).toBe(true);
    closeZartigl(h);
    expect(engine.destroy).toHaveBeenCalled();
    expect(zartiglRegistry.get('V1')).toBeNull();
  });

  it('keeps the updates asked while the engine starts, the last style winning', async () => {
    const { engine } = fakeEngine();
    let started!: () => void;
    engine.init = vi.fn(() => new Promise<undefined>((r) => (started = () => r(undefined))));
    setEngineFactory(async () => ({ engine: engine as ZartiglEngine, title: null }));
    const h = openZartigl('V1', { map: MAP, before: undefined, spec: SPEC });
    await h.update({ style: { palette: 'ice' } });
    await flush();
    await h.update({ style: { palette: 'thermal' }, time: 2 });
    expect(engine.update).not.toHaveBeenCalled();
    started();
    await flush();
    expect(engine.update).toHaveBeenCalledTimes(1);
    expect(engine.update).toHaveBeenCalledWith({ style: { palette: 'thermal' }, time: 2 });
    // Ready: at once; a failure is said in the status, not thrown.
    engine.update.mockRejectedValueOnce(new Error('boom'));
    await expect(h.update({ depth: -10 })).resolves.toBeUndefined();
    expect(h.getSnapshot().message).toBe('boom');
    closeZartigl(h);
  });

  it('offers playback on a GeoVideo source only (a Zarr cube is stepped, never streamed)', async () => {
    const { engine } = fakeEngine();
    engine.getSource = () => ({ id: 'cube', type: 'zarr' });
    setEngineFactory(async () => ({ engine: engine as ZartiglEngine, title: null }));
    const h = openZartigl('V1', { map: MAP, before: undefined, spec: SPEC });
    await flush();
    expect(h.getSnapshot().time?.values).toHaveLength(4);
    expect(h.getSnapshot().playback).toBeNull();
    closeZartigl(h);
  });

  it('follows the status and the steps, telling its widgets', async () => {
    const { engine, fire } = fakeEngine();
    setEngineFactory(async () => ({ engine: engine as ZartiglEngine, title: null }));
    const h = openZartigl('V2', { map: MAP, before: undefined, spec: SPEC });
    await flush();
    const seen = vi.fn();
    h.subscribe(seen);
    fire('status', { phase: 'fetching', time: 0, completed: 1, total: 4 });
    expect(h.getSnapshot()).toMatchObject({
      phase: 'fetching',
      progress: { completed: 1, total: 4 },
    });
    fire('status', { phase: 'ready', time: 0 });
    expect(h.getSnapshot().phase).toBe('ready');
    await h.step(1);
    expect(h.getSnapshot().time?.current).toBe(3);
    fire('status', { phase: 'error', error: new Error('no data') });
    expect(h.getSnapshot()).toMatchObject({ phase: 'error', message: 'no data' });
    expect(seen).toHaveBeenCalledTimes(4);
    closeZartigl(h);
  });

  it('asks a point at the depth and time shown', async () => {
    const { engine } = fakeEngine();
    setEngineFactory(async () => ({ engine: engine as ZartiglEngine, title: null }));
    const h = openZartigl('V3', { map: MAP, before: undefined, spec: SPEC });
    await flush();
    await h.timeSeries(1, 2);
    expect(engine.queryTimeSeries).toHaveBeenCalledWith({
      longitude: 1,
      latitude: 2,
      depth: 0,
      maxPoints: 256,
    });
    await h.depthProfile(1, 2);
    expect(engine.queryDepthProfile).toHaveBeenCalledWith({ longitude: 1, latitude: 2, time: 2 });
    closeZartigl(h);
  });

  it('drops an engine that arrives after its view left, and reports a failure', async () => {
    const { engine } = fakeEngine();
    let resolve: (v: Awaited<ReturnType<EngineFactory>>) => void = () => undefined;
    setEngineFactory(() => new Promise((r) => (resolve = r)));
    const h = openZartigl('V4', { map: MAP, before: undefined, spec: SPEC });
    closeZartigl(h);
    resolve({ engine: engine as ZartiglEngine, title: null });
    await flush();
    expect(engine.destroy).toHaveBeenCalled();
    expect(engine.init).not.toHaveBeenCalled();

    setEngineFactory(async () => {
      throw new Error('unknown layer');
    });
    const bad = openZartigl('V5', { map: MAP, before: undefined, spec: SPEC });
    await flush();
    expect(bad.getSnapshot()).toMatchObject({ phase: 'error', message: 'unknown layer' });
    closeZartigl(bad);
  });

  it('suspends the engines while the page is hidden', async () => {
    const { engine } = fakeEngine();
    setEngineFactory(async () => ({ engine: engine as ZartiglEngine, title: null }));
    const h = openZartigl('V6', { map: MAP, before: undefined, spec: SPEC });
    await flush();
    const state = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(engine.suspend).toHaveBeenCalled();
    state.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(engine.resume).toHaveBeenCalled();
    state.mockRestore();
    closeZartigl(h);
  });
});
