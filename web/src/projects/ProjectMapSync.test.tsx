// SPDX-License-Identifier: GPL-3.0-or-later
import { act, render } from '@testing-library/react';

import { MapContext, MapStyleContext, type MaplibreMap } from '@/map/context';
import type { MapxStyle } from '@/mapx-style/MapxStyle';
import { project, projectStore } from '@/test/projects';

import { decodeProjectMap } from './map-settings';
import { applyProjectMap } from './apply-map';
import { ProjectMapSync } from './ProjectMapSync';
import { ProjectsContext } from './store';

function fakes() {
  const calls: unknown[][] = [];
  const rec =
    (name: string) =>
    (...args: unknown[]) =>
      void calls.push([name, ...args]);
  const map = { setMaxBounds: rec('maxBounds'), fitBounds: rec('fit'), jumpTo: rec('jump'), easeTo: rec('ease') };
  const style = { setGlobe: rec('globe'), setBoundaryType: rec('boundary'), setCountryHighlight: rec('countries') };
  return { map, style, calls };
}

const ALPS = decodeProjectMap({
  mapPosition: { z: 5, lat: 46, lng: 6, n: 48, s: 44, e: 11, w: 2, fitToBounds: false, useMaxBounds: true },
  mapProjection: { name: 'globe', disableGlobe: false },
  mapBoundaryType: 'wmo',
  countries: ['CHE'],
});

describe('applyProjectMap', () => {
  it('limits panning, sets projection, boundaries and countries, then moves', () => {
    const { map, style, calls } = fakes();
    applyProjectMap(map, style, ALPS, { move: true, animate: false });
    expect(calls).toEqual([
      ['maxBounds', [[2, 44], [11, 48]]],
      // A panning limit leaves no globe (legacy).
      ['globe', false],
      ['boundary', 'wmo'],
      ['countries', ['CHE']],
      ['jump', { center: [6, 46], zoom: 5 }],
    ]);
  });

  it('fits the extent when asked, animated on a switch; keeps the camera when told', () => {
    const { map, style, calls } = fakes();
    const fit = { ...ALPS, position: ALPS.position && { ...ALPS.position, fitToBounds: true, useMaxBounds: false } };
    applyProjectMap(map, style, fit, { move: true, animate: true });
    expect(calls.at(0)).toEqual(['maxBounds', null]);
    expect(calls.at(1)).toEqual(['globe', true]);
    expect(calls.at(-1)).toEqual(['fit', [[2, 44], [11, 48]], { animate: true }]);
    calls.length = 0;
    applyProjectMap(map, style, fit, { move: false, animate: true });
    expect(calls.map((c) => c[0])).toEqual(['maxBounds', 'globe', 'boundary', 'countries']);
  });
});

describe('ProjectMapSync', () => {
  async function setup(positionInUrl: boolean) {
    const store = await projectStore([project('P', { map: ALPS }), project('Q')], 'http://app.test/?project=P');
    const f = fakes();
    const ui = (
      <ProjectsContext value={store}>
        <MapContext value={{ ...f.map } as unknown as MaplibreMap}>
          <MapStyleContext value={f.style as unknown as MapxStyle}>
            <ProjectMapSync positionInUrl={positionInUrl} />
          </MapStyleContext>
        </MapContext>
      </ProjectsContext>
    );
    render(ui);
    return { store, ...f };
  }

  it('keeps a position from the URL for the first project, then moves on a switch', async () => {
    const { store, calls } = await setup(true);
    expect(calls.some((c) => c[0] === 'jump')).toBe(false);
    expect(calls).toContainEqual(['countries', ['CHE']]);
    await act(() => store.switchTo('Q'));
    expect(calls).toContainEqual(['countries', []]);
    await act(() => store.switchTo('P'));
    expect(calls.at(-1)).toEqual(['ease', { center: [6, 46], zoom: 5 }]);
  });

  it('does not move again when the same project reloads (sign-in)', async () => {
    const { store, calls } = await setup(false);
    expect(calls.filter((c) => c[0] === 'jump')).toHaveLength(1);
    await act(() => store.refresh());
    expect(calls.filter((c) => c[0] === 'jump' || c[0] === 'ease')).toHaveLength(1);
  });
});
