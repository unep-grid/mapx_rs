// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { Map as MaplibreMap } from 'maplibre-gl';

import { WidgetCard } from '@/components/dashboard';
import { TooltipProvider } from '@/components/ui/tooltip';
import { MapContext } from '@/map/context';
import { axeViolations } from '@/test/axe';
import { createOpenWindows, ViewsContext, type ViewsState } from '@/views/store';
import type { ViewItem } from '@/views/types';

import {
  closeZartigl,
  openZartigl,
  setEngineFactory,
  type ZartiglEngine,
  type ZartiglHandle,
} from '../../zartigl/runtime';
import type { WidgetSpec } from '../widgets';
import CubeWidget from './CubeWidget';
import { placeText, valueOf } from './text';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 6);
const TIMES = [T0, T0 + DAY, T0 + 2 * DAY, T0 + 10 * DAY];

function fakeEngine(source: 'geovideo' | 'zarr' = 'geovideo') {
  const handlers = new Map<string, ((...a: never[]) => void)[]>();
  const state = { time: TIMES[3] ?? 0, depth: -0.5, playing: false, loop: true, sps: 4 };
  const fire = (event: string) => handlers.get(event)?.forEach((h) => (h as () => void)());
  const engine = {
    init: vi.fn(async () => undefined),
    update: vi.fn(async (u: { time?: number; depth?: number; geoVideo?: { loop?: boolean } }) => {
      if (u.time !== undefined) state.time = u.time;
      if (u.depth !== undefined) state.depth = u.depth;
      if (u.geoVideo?.loop !== undefined) state.loop = u.geoVideo.loop;
    }),
    destroy: vi.fn(),
    suspend: vi.fn(),
    resume: vi.fn(),
    play: vi.fn(async () => {
      state.playing = true;
      fire('playbackChange');
    }),
    pause: vi.fn(() => {
      state.playing = false;
      fire('playbackChange');
    }),
    stepTime: vi.fn(async (o: -1 | 1) => {
      const i = TIMES.indexOf(state.time) + o;
      state.time = TIMES[Math.max(0, Math.min(TIMES.length - 1, i))] ?? state.time;
      return true;
    }),
    on(event: string, h: (...a: never[]) => void) {
      handlers.set(event, [...(handlers.get(event) ?? []), h]);
    },
    getTimeMeta: () => ({
      min: T0,
      max: TIMES[3] ?? T0,
      size: 4,
      values: TIMES,
      current: state.time,
      granularity: 'day' as const,
    }),
    getDepthMeta: () => ({
      values: [-0.5, -15.8, -77.9, -380.2],
      label: 'depth',
      units: 'm',
      current: state.depth,
    }),
    getLegend: () => ({ type: 'gradient' as const, palette: 'thermal', unit: '°C' }),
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
      // The engine also loops a data source: the widget plays videos only.
      available: true,
      playing: state.playing,
      loop: state.loop,
      stepsPerSecond: state.sps,
      speeds: [1, 2, 4, 8],
    }),
    getSource: (): { id: string; type: 'geovideo' | 'zarr' } => ({ id: source, type: source }),
    getCapabilities: () => ({ time: true, depth: true, playback: true, pointQuery: true }),
    queryTimeSeries: vi.fn(async () => ({
      longitude: 1,
      latitude: 2,
      points: TIMES.map((t, i) => ({ axisValue: t, values: { thetao: 20 + i } })),
    })),
    queryDepthProfile: vi.fn(async () => ({
      longitude: 1,
      latitude: 2,
      points: [-0.5, -15.8].map((d, i) => ({ axisValue: d, values: { thetao: 25 - i } })),
    })),
  };
  return engine;
}

const VIEW = { id: 'Z1', type: 'vz', title: { en: 'Sea temperature' } } as unknown as ViewItem;
const SPEC: WidgetSpec = { key: 'w', kind: 'k', width: 'md', height: 'auto' };
const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));

let handle: ZartiglHandle;
let engine: ReturnType<typeof fakeEngine>;

async function open(source: 'geovideo' | 'zarr' = 'geovideo') {
  engine = fakeEngine(source);
  setEngineFactory(async () => ({ engine: engine as unknown as ZartiglEngine, title: null }));
  handle = openZartigl('Z1', {
    map: {} as MaplibreMap,
    before: undefined,
    spec: {
      layer: 'sst',
      source: 'auto',
      timeRange: null,
      time: null,
      depth: null,
      geoVideo: {},
      style: {},
    },
  });
  await flush();
}

beforeEach(() => open());

afterEach(() => {
  closeZartigl(handle);
  setEngineFactory(null);
});

function fakeMap() {
  const clicks = new Set<(e: { lngLat: { lng: number; lat: number } }) => void>();
  const canvas = document.createElement('canvas');
  return {
    on: (_t: string, l: (e: { lngLat: { lng: number; lat: number } }) => void) => clicks.add(l),
    off: (_t: string, l: (e: { lngLat: { lng: number; lat: number } }) => void) => clicks.delete(l),
    getCanvas: () => canvas,
    getCenter: () => ({ lng: 0, lat: 0 }),
    click: (lng: number, lat: number) => {
      for (const l of [...clicks]) l({ lngLat: { lng, lat } });
    },
  };
}

function show(view: ViewItem = VIEW, views?: ViewsState) {
  const map = fakeMap();
  const card = (
    <TooltipProvider>
      <MapContext value={map as unknown as MaplibreMap}>
        <WidgetCard title="Sea temperature">
          <CubeWidget view={view} spec={SPEC} />
        </WidgetCard>
      </MapContext>
    </TooltipProvider>
  );
  const r = render(views ? <ViewsContext value={views}>{card}</ViewsContext> : card);
  return { map, ...r };
}

describe('4D cube widget', () => {
  it('shows the date in its header, the chart as the control, the depth rail and the bar', async () => {
    show();
    const date = screen.getByRole('button', { name: 'Date shown: Jan 16, 2026. Choose another' });
    const slider = screen.getByRole('slider', { name: 'Date shown' });
    expect(slider).toHaveAttribute('aria-valuetext', 'Jan 16, 2026');
    expect(slider).toHaveAccessibleDescription('Pick a point on the map to see its values');
    const playback = screen.getByRole('group', { name: 'Playback' });
    fireEvent.click(within(playback).getByRole('button', { name: 'Previous step' }));
    await flush();
    expect(engine.stepTime).toHaveBeenCalledWith(-1);
    expect(slider).toHaveAttribute('aria-valuetext', 'Jan 8, 2026');
    fireEvent.keyDown(slider, { key: 'Home' });
    await flush();
    expect(engine.update).toHaveBeenCalledWith({ time: T0 });
    expect(date).toHaveTextContent('Jan 6, 2026');
    fireEvent.click(within(playback).getByRole('button', { name: 'Play' }));
    await flush();
    expect(within(playback).getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    const loop = screen.getByRole('button', { name: 'Loop' });
    expect(loop).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(loop);
    await flush();
    expect(engine.update).toHaveBeenCalledWith({ geoVideo: { loop: false } });
    // The depth rail beside the chart over time.
    const depth = screen.getByRole('slider', { name: 'Depth shown' });
    expect(depth).toHaveAttribute('aria-valuetext', '0.5 m');
    fireEvent.keyDown(depth, { key: 'ArrowDown' });
    await flush();
    expect(engine.update).toHaveBeenCalledWith({ depth: -15.8 });
    // The speed, in the dropdown menu.
    fireEvent.pointerDown(screen.getByRole('button', { name: 'More settings' }));
    const currentSpeed = await screen.findByRole('menuitemradio', { name: '4 per second' });
    expect(currentSpeed).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('menuitemradio', { name: '2 per second' }));
    await flush();
    expect(engine.update).toHaveBeenCalledWith({ geoVideo: { stepsPerSecond: 2 } });
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('chooses a date in a calendar of the dates with data', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: /^Date shown: Jan 16, 2026/ }));
    const grid = await screen.findByRole('grid', { name: 'Dates with data' });
    fireEvent.click(within(grid).getByRole('button', { name: 'January 7, 2026' }));
    await flush();
    expect(engine.update).toHaveBeenCalledWith({ time: T0 + DAY });
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
  });

  it('steps through a data source but does not play it', async () => {
    closeZartigl(handle);
    await open('zarr');
    show();
    const playback = screen.getByRole('group', { name: 'Playback' });
    expect(within(playback).getByRole('button', { name: 'Play' })).toBeDisabled();
    expect(within(playback).getByRole('button', { name: 'Next step' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Loop' })).toBeDisabled();
    fireEvent.pointerDown(screen.getByRole('button', { name: 'More settings' }));
    expect(await screen.findByText(/Playing needs a video source/)).toBeInTheDocument();
  });

  it('draws the values of a picked point over time, or by depth, until closed', async () => {
    const { map } = show();
    const pick = screen.getByRole('button', { name: 'Pick a point on the map' });
    fireEvent.click(pick);
    expect(pick).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Click on the map, or Escape to stop')).toBeInTheDocument();
    act(() => map.click(-45.6, 12.3));
    await flush();
    expect(engine.queryTimeSeries).toHaveBeenCalledWith({
      longitude: -45.6,
      latitude: 12.3,
      depth: -0.5,
      maxPoints: 256,
    });
    const table = screen.getByRole('table', { name: 'Over time, At 12.3° N, 45.6° W' });
    expect(within(table).getAllByRole('row')).toHaveLength(TIMES.length + 1);
    // By depth: the chart runs down the levels, no rail beside it.
    fireEvent.click(screen.getByRole('radio', { name: 'Depth' }));
    await flush();
    expect(engine.queryDepthProfile).toHaveBeenCalled();
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3);
    expect(screen.getAllByRole('slider', { name: 'Depth shown' })).toHaveLength(1);
    expect(screen.getByRole('slider', { name: 'Depth shown' })).toHaveAttribute(
      'aria-orientation',
      'vertical',
    );
    expect(await axeViolations(document.body)).toEqual([]);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'More settings' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Close the chart' }));
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('opens the style window directly from the control bar for editors only', () => {
    const styleEditors = createOpenWindows();
    const views = { project: 'P', styleEditors } as unknown as ViewsState;
    const mine = { ...VIEW, projectId: 'P', editable: true, zartigl: {} } as unknown as ViewItem;
    const { unmount } = show(mine, views);
    fireEvent.click(screen.getByRole('button', { name: 'Set the style of this view' }));
    expect(styleEditors.getSnapshot().map((w) => w.key)).toEqual(['P\nZ1']);
    unmount();
    show({ ...mine, editable: false } as ViewItem, views);
    expect(
      screen.queryByRole('button', { name: 'Set the style of this view' }),
    ).not.toBeInTheDocument();
  });

  it('names a place and reads the value of a sample', () => {
    expect(placeText({ lng: 7.4, lat: -46.91 }, 'en')).toBe('46.91° S, 7.4° E');
    expect(valueOf({ u: 1, v: 2, speed: 3 })).toBe(3);
    expect(valueOf({ thetao: 12 })).toBe(12);
    expect(valueOf({})).toBeNaN();
  });
});
