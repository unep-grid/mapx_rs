// SPDX-License-Identifier: GPL-3.0-or-later
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import type { CogStyle } from '@/map/cog-style';
import { axeViolations } from '@/test/axe';

import { decodeForm, type SaveResult, type ViewEditApi } from './edit';
import { RasterStyleWindow } from './RasterStyleWindow';
import {
  createActiveViews,
  createOpenWindows,
  createStylePreviews,
  ViewsContext,
  type ViewsState,
} from './store';

const VR_FORM = {
  view: {
    id: 'V2',
    type: 'vr',
    versionId: '4',
    projectId: 'P',
    data: {
      title: { en: 'Elevation' },
      source: { type: 'cog', id: 'mx_c' },
      style: { mode: 'band', band: 1, min: 10, max: 90, palette: 'viridis', opacity: 1 },
    },
  },
  cog: {
    zoom: 9,
    bands: [
      {
        type: 'Float32',
        interp: 'Gray',
        nodata: -9999,
        min: 0,
        max: 100,
        mean: 40,
        std: 10,
        hist: { min: 0, max: 100, counts: [1, 4, 9, 4, 1] },
      },
    ],
  },
  editors: [],
  projects: [],
};

function setup(save: (body: Record<string, unknown>) => Promise<SaveResult>) {
  const api = {
    load: vi.fn(async () => decodeForm(VR_FORM)),
    save: vi.fn(async (_p: string, _v: string, b: Record<string, unknown>) => save(b)),
  } as unknown as ViewEditApi;
  const stylePreviews = createStylePreviews();
  const reload = vi.fn();
  const views = {
    views: [],
    active: createActiveViews(),
    reload,
    styleEditors: createOpenWindows(),
    stylePreviews,
  } as unknown as ViewsState;
  const rendered = render(
    <ViewsContext value={views}>
      <RasterStyleWindow
        project="P"
        viewId="V2"
        title="Elevation"
        onClose={vi.fn()}
        api={api}
        previewDelay={0}
      />
    </ViewsContext>,
  );
  return { stylePreviews, reload, rendered };
}

const win = () => screen.getByRole('dialog', { name: /Elevation/ });

describe('RasterStyleWindow', () => {
  // The window loads lazily and validates on change: slow under the full suite.
  beforeAll(() => configure({ asyncUtilTimeout: 5000 }));
  afterAll(() => configure({ asyncUtilTimeout: 1000 }));

  it('previews a new domain, refuses a reversed one, saves the style', async () => {
    const save = vi.fn<(body: Record<string, unknown>) => Promise<SaveResult>>(async () => ({
      ok: true,
      versionId: '5',
    }));
    const { stylePreviews, reload, rendered } = setup(save);
    const min = await within(win()).findByRole('textbox', { name: 'Lowest value' });
    expect(min).toHaveValue('10');
    expect(stylePreviews.getSnapshot().has('V2')).toBe(false);

    fireEvent.click(within(win()).getByRole('button', { name: 'Mean ± 2σ' }));
    await waitFor(() =>
      expect(stylePreviews.getSnapshot().get('V2')).toMatchObject({ min: 20, max: 60 }),
    );

    fireEvent.change(min, { target: { value: '70' } });
    expect(await within(win()).findByText('Above the lowest value.')).toBeInTheDocument();
    const saveButton = within(win()).getByRole('button', { name: 'Save' });
    expect(saveButton).toBeDisabled();

    fireEvent.change(min, { target: { value: '5' } });
    fireEvent.click(within(win()).getByRole('switch', { name: /Reverse the palette/ }));
    fireEvent.click(saveButton);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const style = save.mock.calls[0]?.[0].style as CogStyle;
    expect(style).toMatchObject({
      min: 5,
      max: 60,
      reverse: true,
      palette: 'viridis',
      nodata: null,
    });
    expect(save.mock.calls[0]?.[0].versionId).toBe('4');
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(await axeViolations(rendered.container)).toEqual([]);
  });
});

describe('RasterStyleWindow, numbers as shown', () => {
  it('opens unedited when the stored domain has float noise', async () => {
    const noisy = structuredClone(VR_FORM);
    noisy.view.data.style.min = 7.399000000000001;
    const api = {
      load: vi.fn(async () => decodeForm(noisy)),
      save: vi.fn(),
    } as unknown as ViewEditApi;
    const stylePreviews = createStylePreviews();
    const views = {
      views: [],
      active: createActiveViews(),
      reload: vi.fn(),
      styleEditors: createOpenWindows(),
      stylePreviews,
    } as unknown as ViewsState;
    render(
      <ViewsContext value={views}>
        <RasterStyleWindow
          project="P"
          viewId="V2"
          title="Elevation"
          onClose={vi.fn()}
          api={api}
          previewDelay={0}
        />
      </ViewsContext>,
    );
    const min = await within(win()).findByRole('textbox', { name: 'Lowest value' });
    expect(min).toHaveValue('7.399');
    expect(within(win()).getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(stylePreviews.getSnapshot().has('V2')).toBe(false);
  });
});

describe('RasterStyleWindow, modes', () => {
  const ok = () =>
    vi.fn<(body: Record<string, unknown>) => Promise<SaveResult>>(async () => ({
      ok: true,
      versionId: '5',
    }));

  it('shows the band histogram; Relief previews and saves the light', async () => {
    const save = ok();
    const { stylePreviews } = setup(save);
    expect(await within(win()).findByRole('img', { name: 'Values of band 1' })).toBeVisible();
    // One band: no Image mode.
    expect(within(win()).queryByRole('radio', { name: 'Image' })).toBeNull();
    fireEvent.click(within(win()).getByRole('radio', { name: 'Relief' }));
    expect(await within(win()).findByRole('slider', { name: 'Light from' })).toBeVisible();
    // Grey relief: the ramp's sections go.
    expect(within(win()).queryByRole('img', { name: 'Values of band 1' })).toBeNull();
    await waitFor(() =>
      expect(stylePreviews.getSnapshot().get('V2')).toMatchObject({ mode: 'hillshade' }),
    );
    fireEvent.change(within(win()).getByRole('textbox', { name: 'Vertical exaggeration' }), {
      target: { value: '0' },
    });
    expect(await within(win()).findByText('Above zero.')).toBeInTheDocument();
    fireEvent.change(within(win()).getByRole('textbox', { name: 'Vertical exaggeration' }), {
      target: { value: '2' },
    });
    fireEvent.click(within(win()).getByRole('switch', { name: /Colours of the ramp/ }));
    expect(await within(win()).findByRole('img', { name: 'Values of band 1' })).toBeVisible();
    fireEvent.click(within(win()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0]?.[0].style).toMatchObject({
      mode: 'hillshade',
      min: 10,
      hillshade: { azimuth: 315, z: 2, blend: true },
      rgb: { bands: [1, 2, 3] },
    });
  });
});
