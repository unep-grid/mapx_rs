// SPDX-License-Identifier: GPL-3.0-or-later
// The zartigl views on the map (docs/views.md, "Zartigl views"): one handle
// per view drawn, holding its engine (`@fxi/zartigl`, loaded on first use)
// and a snapshot of what its widgets show (status, time, depth, playback,
// legend), new at each engine event. Widgets read a handle by view id and
// act through it; the map renderer (view-types/vz.ts) opens and closes
// handles with the view. A hidden page suspends every engine (no frame, no
// request) and resumes them when shown again.
import type {
  DepthMeta,
  Legend,
  PlaybackState,
  QueryDepthProfileOptions,
  QueryPointOptions,
  TimeMeta,
  ZarrPointSeriesResult,
  Zartigl,
  ZartiglStatus,
  ZartiglUpdate,
} from '@fxi/zartigl';
import type { Map as MaplibreMap } from 'maplibre-gl';

import { type ZartiglSpec, zartiglOptions } from './spec';

/** The style drawn: the layer's own, then the override. */
export type ZartiglStyle = ReturnType<Zartigl['getStyle']>;

/** The engine methods used here (a fake implements them in tests; `Zartigl` is assignable). */
export interface ZartiglEngine {
  init(): Promise<void>;
  update(input: ZartiglUpdate): Promise<void>;
  destroy(): void;
  suspend(): void;
  resume(): void;
  play(): Promise<void>;
  pause(): void;
  stepTime(offset: -1 | 1): Promise<boolean>;
  on(event: string, handler: (...args: never[]) => void): unknown;
  getTimeMeta(): TimeMeta;
  getDepthMeta(): DepthMeta;
  getLegend(): Legend;
  getPlaybackState(): PlaybackState;
  /** The source drawn (its catalog type); undefined before it loads. */
  getSource(): { id: string; type: string } | undefined;
  getStyle(): ZartiglStyle;
  getCapabilities(): { time: boolean; depth: boolean; playback: boolean; pointQuery: boolean };
  queryTimeSeries(options: QueryPointOptions): Promise<ZarrPointSeriesResult>;
  queryDepthProfile(options: QueryDepthProfileOptions): Promise<ZarrPointSeriesResult>;
}

/** Catalog title of a layer, by language. */
export type LayerTitle = Readonly<Record<string, string>>;

export interface EngineOptions {
  id: string;
  map: MaplibreMap;
  before: string | undefined;
  spec: ZartiglSpec;
  /** Its layers were added (or a source change added one): back at the view's place. */
  placed?: () => void;
}

/** Makes an engine and gives the catalog title of its layer. */
export type EngineFactory = (
  options: EngineOptions,
) => Promise<{ engine: ZartiglEngine; title: LayerTitle | null }>;

export type Phase = 'loading' | 'fetching' | 'ready' | 'blocked' | 'error';

export interface ZartiglSnapshot {
  phase: Phase;
  /** Fetching: chunks done and to do. */
  progress: { completed: number; total: number } | null;
  /** Blocked or failed: the engine's message. */
  message: string | null;
  title: LayerTitle | null;
  /** Steps in ms since the epoch; null when the layer has no time axis. */
  time: { values: readonly number[]; current: number | null; granularity: string } | null;
  /** Levels (negative below the surface, as the engine gives them); null without depth. */
  depth: {
    values: readonly number[];
    current: number | null;
    units: string;
    locked: boolean;
  } | null;
  playback: PlaybackState | null;
  legend: Legend | null;
  /** Point queries (time series, depth profile). */
  pointQuery: boolean;
  /** Active source type (`geovideo`, `zarr`, `wmts`), or null before load. */
  sourceType: string | null;
}

const LOADING: ZartiglSnapshot = {
  phase: 'loading',
  progress: null,
  message: null,
  title: null,
  time: null,
  depth: null,
  playback: null,
  legend: null,
  pointQuery: false,
  sourceType: null,
};

/** The engine and the built-in catalog, loaded on first use. */
const defaultFactory: EngineFactory = async ({ id, map, before, spec }) => {
  const [{ Zartigl }, { catalog }] = await Promise.all([
    import('@fxi/zartigl'),
    import('@fxi/zartigl/catalog'),
  ]);
  const entry = catalog.layers.find((l) => l.id === spec.layer || l.aliases?.includes(spec.layer));
  const options = zartiglOptions(spec);
  // The style is checked by the API and read by the engine as it stands.
  const style = options.style as NonNullable<ConstructorParameters<typeof Zartigl>[0]['style']>;
  const engine = new Zartigl({ id, map, catalog, before, ...options, style });
  return { engine: engine as unknown as ZartiglEngine, title: entry?.title ?? null };
};

let factory: EngineFactory = defaultFactory;

/** Tests give their own engines; `null` restores the real one. */
export function setEngineFactory(f: EngineFactory | null): void {
  factory = f ?? defaultFactory;
}

export class ZartiglHandle {
  readonly viewId: string;
  private engine: ZartiglEngine | null = null;
  private snapshot: ZartiglSnapshot = LOADING;
  private readonly listeners = new Set<() => void>();
  private closed = false;
  // Updates asked before the engine is ready, merged; applied once it is.
  private ready = false;
  private pending: ZartiglUpdate | null = null;

  constructor(viewId: string) {
    this.viewId = viewId;
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getSnapshot = (): ZartiglSnapshot => this.snapshot;

  private set(next: Partial<ZartiglSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...next };
    for (const l of this.listeners) l();
  }

  /** Reads the engine's axes, playback and legend again. */
  private refresh(): void {
    const e = this.engine;
    if (!e || this.closed) return;
    const caps = e.getCapabilities();
    const t = caps.time ? e.getTimeMeta() : null;
    const d = caps.depth ? e.getDepthMeta() : null;
    const playback = e.getPlaybackState();
    this.set({
      time: t ? { values: t.values, current: t.current ?? null, granularity: t.granularity } : null,
      depth:
        d && d.values.length > 1
          ? {
              values: d.values,
              current: d.current ?? null,
              units: d.units ?? 'm',
              locked: d.locked ?? false,
            }
          : null,
      // Played only from GeoVideo: a Zarr cube left playing would stream the whole period.
      playback: playback.available && e.getSource()?.type === 'geovideo' ? playback : null,
      legend: e.getLegend(),
      pointQuery: caps.pointQuery,
      sourceType: e.getSource()?.type ?? null,
    });
  }

  private readonly onStatus = (s: ZartiglStatus) => {
    if (s.phase === 'metadata') this.set({ phase: 'loading', progress: null, message: null });
    else if (s.phase === 'fetching')
      this.set({ phase: 'fetching', progress: { completed: s.completed, total: s.total } });
    else if (s.phase === 'blocked') this.set({ phase: 'blocked', message: s.message });
    else if (s.phase === 'error') this.set({ phase: 'error', message: s.error.message });
    else this.set({ phase: 'ready', progress: null, message: null });
  };

  /** Starts the engine; resolves once its metadata is in (or it failed). */
  async open(options: Omit<EngineOptions, 'id'>): Promise<void> {
    try {
      const { engine, title } = await factory({ ...options, id: layerIdOf(this.viewId) });
      if (this.closed) {
        engine.destroy();
        return;
      }
      this.engine = engine;
      this.set({ title });
      const refresh = () => this.refresh();
      engine.on('status', this.onStatus);
      if (options.placed)
        for (const event of ['loaded', 'sourceChange']) engine.on(event, options.placed);
      for (const event of ['loaded', 'timeChange', 'playbackChange', 'sourceChange', 'axesChange'])
        engine.on(event, refresh);
      await engine.init();
      if (hidden()) engine.suspend();
      options.placed?.();
      this.ready = true;
      const pending = this.pending;
      this.pending = null;
      if (pending) await this.update(pending);
      this.refresh();
    } catch (e) {
      if (!this.closed)
        this.set({ phase: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }

  close(): void {
    this.closed = true;
    this.engine?.destroy();
    this.engine = null;
    this.listeners.clear();
  }

  suspend(): void {
    this.engine?.suspend();
  }

  resume(): void {
    this.engine?.resume();
  }

  async play(): Promise<void> {
    await this.engine?.play();
  }

  pause(): void {
    this.engine?.pause();
  }

  async step(offset: -1 | 1): Promise<void> {
    await this.engine?.stepTime(offset);
    this.refresh();
  }

  /** Asks the engine for a change; kept until it is ready. A failure is said in the status. */
  async update(input: ZartiglUpdate): Promise<void> {
    if (this.closed) return;
    if (!this.ready || !this.engine) {
      this.pending = { ...this.pending, ...input };
      return;
    }
    try {
      await this.engine.update(input);
    } catch (e) {
      if (!this.closed)
        this.set({ phase: 'error', message: e instanceof Error ? e.message : String(e) });
      return;
    }
    this.refresh();
  }

  /** The style drawn (null before the engine is there). */
  style(): ZartiglStyle | null {
    return this.engine?.getStyle() ?? null;
  }

  async timeSeries(longitude: number, latitude: number): Promise<ZarrPointSeriesResult | null> {
    const depth = this.snapshot.depth?.current ?? undefined;
    return (
      (await this.engine?.queryTimeSeries({ longitude, latitude, depth, maxPoints: 256 })) ?? null
    );
  }

  async depthProfile(longitude: number, latitude: number): Promise<ZarrPointSeriesResult | null> {
    const time = this.snapshot.time?.current ?? undefined;
    return (await this.engine?.queryDepthProfile({ longitude, latitude, time })) ?? null;
  }
}

/** The id of a view's zartigl layer (the engine names its layer so). */
export const layerIdOf = (viewId: string) => `mx-view:${viewId}:zartigl`;

const hidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/** The handles of the views drawn, by view id. */
const handles = new Map<string, ZartiglHandle>();
const registryListeners = new Set<() => void>();
let version = 0;

function changed(): void {
  version += 1;
  for (const l of registryListeners) l();
}

export const zartiglRegistry = {
  subscribe(listener: () => void): () => void {
    registryListeners.add(listener);
    return () => registryListeners.delete(listener);
  },
  /** Changes when a handle comes or goes. */
  getVersion: (): number => version,
  get: (viewId: string): ZartiglHandle | null => handles.get(viewId) ?? null,
};

let watching = false;
function watchVisibility(): void {
  if (watching || typeof document === 'undefined') return;
  watching = true;
  document.addEventListener('visibilitychange', () => {
    for (const h of handles.values()) {
      if (hidden()) h.suspend();
      else h.resume();
    }
  });
}

/** Opens the handle of a view drawn (its engine starts in the background). */
export function openZartigl(viewId: string, options: Omit<EngineOptions, 'id'>): ZartiglHandle {
  handles.get(viewId)?.close();
  const handle = new ZartiglHandle(viewId);
  handles.set(viewId, handle);
  watchVisibility();
  changed();
  void handle.open(options);
  return handle;
}

/** Closes the handle of a view gone from the map (its engine, layer and requests go). */
export function closeZartigl(handle: ZartiglHandle): void {
  handle.close();
  if (handles.get(handle.viewId) === handle) {
    handles.delete(handle.viewId);
    changed();
  }
}
