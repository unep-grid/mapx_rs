// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Map as MaplibreMap } from 'maplibre-gl';

import { axeViolations } from '@/test/axe';

import {
  closeZartigl,
  openZartigl,
  setEngineFactory,
  type ZartiglEngine,
  type ZartiglHandle,
  type ZartiglStyle,
} from '../zartigl/runtime';
import type { ZartiglSpec } from '../zartigl/spec';
import { decodeForm, type SaveResult, type ViewEditApi } from './edit';
import {
  createActiveViews,
  createOpenWindows,
  createStylePreviews,
  ViewsContext,
  type ViewsState,
} from './store';
import { ZartiglStyleWindow } from './ZartiglStyleWindow';

const SPEC = {
  layer: '61a81ddd-6c8e-4020-a59f-06ef13a90419',
  source: 'auto',
  timeRange: null,
  time: null,
  depth: null,
  geoVideo: {},
  style: { palette: 'thermal' },
};

const FORM = {
  view: {
    id: 'Z1',
    type: 'vz',
    versionId: '4',
    projectId: 'P',
    data: { title: { en: 'Currents' }, zartigl: SPEC },
  },
  editors: [],
  projects: [],
};

const DRAWN: ZartiglStyle = {
  palette: 'thermal',
  reversePalette: false,
  renderMode: 'raster+particles',
  particles: {
    density: 0.05,
    speed: 1,
    fade: 0.9,
    grade: 'off',
    backdrop: { enabled: false, source: 'color', color: '#000000', opacity: 0 },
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
    alphaFadeCurve: 'linear',
  },
};

function fakeEngine(sourceType: 'zarr' | 'geovideo' | 'wmts' = 'zarr') {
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
    getTimeMeta: () => ({ min: 0, max: 0, size: 1, values: [0], current: 0, granularity: 'day' }),
    getDepthMeta: () => ({ values: [0], label: 'depth', units: 'm', current: 0 }),
    getLegend: () => ({
      type: 'gradient' as const,
      palette: 'thermal',
      min: 0,
      max: 2,
      unit: 'm/s',
    }),
    getPlaybackState: () => ({
      available: false,
      playing: false,
      loop: true,
      stepsPerSecond: 4,
      speeds: [4],
    }),
    getStyle: () => DRAWN,
    getSource: () => ({ id: 'cube', type: sourceType }),
    getCapabilities: () => ({ time: true, depth: false, playback: false, pointQuery: true }),
    queryTimeSeries: vi.fn(),
    queryDepthProfile: vi.fn(),
  };
}

const flush = () => act(() => new Promise((r) => setTimeout(r, 0)));
let handle: ZartiglHandle | null = null;

afterEach(() => {
  if (handle) closeZartigl(handle);
  handle = null;
  setEngineFactory(null);
});

async function setup(
  drawn: boolean,
  save = vi.fn<(body: Record<string, unknown>) => Promise<SaveResult>>(async () => ({
    ok: true,
    versionId: '5',
  })),
  sourceType: 'zarr' | 'geovideo' | 'wmts' = 'zarr',
) {
  if (drawn) {
    setEngineFactory(async () => ({
      engine: fakeEngine(sourceType) as unknown as ZartiglEngine,
      title: null,
    }));
    handle = openZartigl('Z1', {
      map: {} as MaplibreMap,
      before: undefined,
      spec: SPEC as ZartiglSpec,
    });
    await flush();
  }
  const api = {
    load: vi.fn(async () => decodeForm(FORM)),
    save: vi.fn(async (_p: string, _v: string, b: Record<string, unknown>) => save(b)),
  } as unknown as ViewEditApi;
  const stylePreviews = createStylePreviews();
  const active = createActiveViews();
  const views = {
    views: [],
    active,
    reload: vi.fn(),
    styleEditors: createOpenWindows(),
    stylePreviews,
  } as unknown as ViewsState;
  render(
    <ViewsContext value={views}>
      <ZartiglStyleWindow
        project="P"
        viewId="Z1"
        title="Currents"
        onClose={vi.fn()}
        api={api}
        previewDelay={0}
      />
    </ViewsContext>,
  );
  return { api, save, stylePreviews, active };
}

const win = () => screen.getByRole('dialog', { name: /Currents/ });

describe('ZartiglStyleWindow', () => {
  it('previews the edits on the map and saves the override with the view', async () => {
    const { save, stylePreviews } = await setup(true);
    const reverse = await within(win()).findByRole('switch', { name: 'Reverse the palette' });
    expect(reverse).not.toBeChecked();
    fireEvent.click(reverse);
    await waitFor(() =>
      expect(stylePreviews.getSnapshot().get('Z1')).toEqual({
        ...SPEC,
        style: { palette: 'thermal', reversePalette: true },
      }),
    );
    // A vector layer draws particles: their section is there, and goes with the mode.
    expect(within(win()).getByRole('slider', { name: 'Density' })).toBeInTheDocument();
    fireEvent.click(within(win()).getByRole('radio', { name: 'Field' }));
    await waitFor(() =>
      expect(within(win()).queryByRole('slider', { name: 'Density' })).not.toBeInTheDocument(),
    );
    // A fixed colour range starts from the legend's.
    fireEvent.click(within(win()).getByRole('switch', { name: 'Fixed colour range' }));
    expect(within(win()).getByRole('textbox', { name: 'Lowest value (m/s)' })).toHaveValue('0');
    fireEvent.change(within(win()).getByRole('textbox', { name: 'Highest value (m/s)' }), {
      target: { value: '1.5' },
    });
    expect(await axeViolations(document.body)).toEqual([]);
    fireEvent.click(within(win()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0]).toEqual([
      {
        versionId: '4',
        zartigl: {
          layer: SPEC.layer,
          source: 'auto',
          geoVideo: {},
          style: {
            palette: 'thermal',
            reversePalette: true,
            renderMode: 'raster',
            raster: { colorDomain: [0, 1.5] },
          },
        },
      },
    ]);
  });

  it('asks to show the view on the map first', async () => {
    const { active } = await setup(false);
    const show = await within(win()).findByRole('button', { name: 'Show on the map' });
    fireEvent.click(show);
    expect(active.getSnapshot()).toContain('Z1');
  });

  it('keeps display controls in particles mode and edits grade, backdrop and reset', async () => {
    const { stylePreviews } = await setup(true);
    // Particles mode still shows Field/Display controls (opacity, vibrance, log scale, colour range).
    await within(win()).findByRole('slider', { name: 'Density' });
    expect(within(win()).getByRole('slider', { name: 'Vibrance' })).toBeInTheDocument();
    expect(within(win()).getByRole('switch', { name: 'Log scale' })).toBeInTheDocument();

    // Toggle vibrant trails and backdrop (flat colour -> field fill).
    fireEvent.click(within(win()).getByRole('switch', { name: 'Vibrant trails' }));
    fireEvent.click(within(win()).getByRole('switch', { name: 'Backdrop' }));
    expect(within(win()).getByRole('button', { name: /Backdrop colour/ })).toBeInTheDocument();
    const backdropGroup = within(win()).getByRole('radiogroup', { name: 'Backdrop fill' });
    fireEvent.click(within(backdropGroup).getByRole('radio', { name: 'Field' }));
    await waitFor(() =>
      expect(stylePreviews.getSnapshot().get('Z1')).toMatchObject({
        style: {
          particles: {
            grade: 'vibrant',
            backdrop: { enabled: true, source: 'field' },
          },
        },
      }),
    );
    expect(within(win()).getByRole('slider', { name: 'Backdrop opacity' })).toBeInTheDocument();

    // Resetting restores the layer's true defaults cleanly.
    fireEvent.click(within(win()).getByRole('button', { name: 'Layer defaults' }));
    await waitFor(() =>
      expect(stylePreviews.getSnapshot().get('Z1')).toEqual({ ...SPEC, style: {} }),
    );
    expect(within(win()).getByRole('switch', { name: 'Vibrant trails' })).not.toBeChecked();
    expect(within(win()).getByRole('switch', { name: 'Backdrop' })).not.toBeChecked();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('notes that WMTS server tiles ignore client styles', async () => {
    await setup(true, undefined, 'wmts');
    expect(
      await within(win()).findByText(
        'Server tiles (WMTS) are styled by the server: these settings have no effect.',
      ),
    ).toBeInTheDocument();
  });
});
