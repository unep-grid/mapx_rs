// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { Map as MaplibreMap } from 'maplibre-gl';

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
import DepthWidget from './DepthWidget';
import SeriesWidget from './SeriesWidget';
import TimeWidget from './TimeWidget';
import { placeText, valueOf } from './text';

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 6);
const TIMES = [T0, T0 + DAY, T0 + 2 * DAY, T0 + 10 * DAY];

function fakeEngine() {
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
      available: true,
      playing: state.playing,
      loop: state.loop,
      stepsPerSecond: state.sps,
      speeds: [1, 2, 4, 8],
    }),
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

beforeEach(async () => {
  engine = fakeEngine();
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
});

afterEach(() => {
  closeZartigl(handle);
  setEngineFactory(null);
});

describe('time widget', () => {
  it('shows the date, steps, plays and loops', async () => {
    render(
      <TooltipProvider>
        <TimeWidget view={VIEW} spec={SPEC} />
      </TooltipProvider>,
    );
    expect(screen.getByText('Jan 16, 2026', { selector: 'p' })).toBeInTheDocument();
    const slider = screen.getByRole('slider', { name: 'Date shown' });
    expect(slider).toHaveAttribute('aria-valuetext', 'Jan 16, 2026');
    fireEvent.click(screen.getByRole('button', { name: 'Previous step' }));
    await flush();
    expect(engine.stepTime).toHaveBeenCalledWith(-1);
    expect(screen.getByText('Jan 8, 2026', { selector: 'p' })).toBeInTheDocument();
    // A key moves one step, to the next date of the axis.
    fireEvent.keyDown(slider, { key: 'Home' });
    await flush();
    expect(engine.update).toHaveBeenCalledWith({ time: T0 });
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await flush();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    const loop = screen.getByRole('button', { name: 'Loop' });
    expect(loop).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(loop);
    await flush();
    expect(engine.update).toHaveBeenCalledWith({ geoVideo: { loop: false } });
    expect(screen.getByRole('combobox', { name: 'Speed' })).toHaveTextContent('4 per second');
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('opens the style window for the editors of the view', () => {
    const styleEditors = createOpenWindows();
    const views = { project: 'P', styleEditors } as unknown as ViewsState;
    const mine = { ...VIEW, projectId: 'P', editable: true, zartigl: {} } as unknown as ViewItem;
    const { unmount } = render(
      <TooltipProvider>
        <ViewsContext value={views}>
          <TimeWidget view={mine} spec={SPEC} />
        </ViewsContext>
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Set the style of this view' }));
    expect(styleEditors.getSnapshot().map((w) => w.key)).toEqual(['P\nZ1']);
    unmount();
    // Others: no way to it.
    render(
      <TooltipProvider>
        <ViewsContext value={views}>
          <TimeWidget view={{ ...mine, editable: false }} spec={SPEC} />
        </ViewsContext>
      </TooltipProvider>,
    );
    expect(
      screen.queryByRole('button', { name: 'Set the style of this view' }),
    ).not.toBeInTheDocument();
  });
});

describe('depth widget', () => {
  it('shows the level from the surface down and asks for another one', async () => {
    render(<DepthWidget view={VIEW} spec={SPEC} />);
    expect(screen.getByText('-0.5 m', { selector: 'p' })).toBeInTheDocument();
    const slider = screen.getByRole('slider', { name: 'Depth shown' });
    expect(slider).toHaveAttribute('aria-valuetext', '-0.5 m');
    fireEvent.keyDown(slider, { key: 'ArrowDown' });
    await flush();
    expect(engine.update).toHaveBeenCalledWith({ depth: -15.8 });
    expect(screen.getByText('-15.8 m', { selector: 'p' })).toBeInTheDocument();
    expect(await axeViolations(document.body)).toEqual([]);
  });
});

describe('series widget', () => {
  function fakeMap() {
    const clicks = new Set<(e: { lngLat: { lng: number; lat: number } }) => void>();
    const canvas = document.createElement('canvas');
    return {
      on: (_t: string, l: (e: { lngLat: { lng: number; lat: number } }) => void) => clicks.add(l),
      off: (_t: string, l: (e: { lngLat: { lng: number; lat: number } }) => void) =>
        clicks.delete(l),
      getCanvas: () => canvas,
      getCenter: () => ({ lng: 0, lat: 0 }),
      click: (lng: number, lat: number) => {
        for (const l of [...clicks]) l({ lngLat: { lng, lat } });
      },
    };
  }

  it('asks for a point on the map, then draws its values over time and by depth', async () => {
    const map = fakeMap();
    render(
      <MapContext value={map as unknown as MaplibreMap}>
        <SeriesWidget view={VIEW} spec={SPEC} />
      </MapContext>,
    );
    expect(screen.getByText('Pick a point to see its values over time.')).toBeInTheDocument();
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
    expect(screen.getByText('At 12.3° N, 45.6° W')).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(TIMES.length + 1);
    fireEvent.click(screen.getByRole('radio', { name: 'By depth' }));
    await flush();
    expect(engine.queryDepthProfile).toHaveBeenCalled();
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(3);
  });

  it('names a place and reads the value of a sample', () => {
    expect(placeText({ lng: 7.4, lat: -46.91 }, 'en')).toBe('46.91° S, 7.4° E');
    expect(valueOf({ u: 1, v: 2, speed: 3 })).toBe(3);
    expect(valueOf({ thetao: 12 })).toBe(12);
    expect(valueOf({})).toBeNaN();
  });
});
