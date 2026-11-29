// SPDX-License-Identifier: GPL-3.0-or-later
// Dropping files on the map, and the Toolbox picker: each readable file
// becomes a local view of the open project, switched on; the others are told.
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';

import { I18nContext, type I18n } from '@/i18n/context';
import { translate } from '@/i18n/translate';
import { dismissToast, getToasts } from '@/lib/toast';
import { notificationCenter } from '@/notifications';
import { createViewFilters } from '@/views/filter-store';
import { createListStore } from '@/views/list-store';
import { createActiveViews, createOpenTable, createTemporaryViews, ViewsContext, type ViewsState } from '@/views/store';

import { AddLocalFilesButton } from './AddLocalFilesButton';
import { memoryLocalViews } from './db';
import { MapFileDrop } from './MapFileDrop';
import { createLocalViews } from './store';

const i18n: I18n = { language: 'en', requestedLanguage: 'en', setLanguage: async () => {}, t: (k, p) => translate(k, {}, p) };

function setup(project: string | null = 'P') {
  notificationCenter.setProject(project);
  const local = createLocalViews(memoryLocalViews());
  local.setProject(project);
  const active = createActiveViews();
  const state = {
    views: [],
    error: false,
    project,
    filters: createViewFilters(),
    table: createOpenTable(),
    metadata: createOpenTable(),
    list: createListStore(null),
    temporary: createTemporaryViews(),
    local,
    active,
  } satisfies ViewsState;
  const wrap = (children: ReactNode) => (
    <I18nContext value={i18n}>
      <ViewsContext value={state}>{children}</ViewsContext>
    </I18nContext>
  );
  return { local, active, wrap };
}

const geojson = (name: string) =>
  new File([JSON.stringify({ type: 'FeatureCollection', features: [{ type: 'Feature', properties: { a: 1 }, geometry: { type: 'Point', coordinates: [6, 46] } }] })], name);

/** A drag event carrying files (jsdom has no DataTransfer). */
function dragWith(type: string, target: Element, files: File[] = []) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: { types: ['Files'], files, dropEffect: 'none' } });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

const settle = () => act(() => new Promise((r) => setTimeout(r, 20)));
const toastTitles = () => getToasts().map((t) => t.title);

afterEach(() => dismissToast());

describe('MapFileDrop', () => {
  it('shows what it reads while files are over the map, and adds the dropped ones as local views', async () => {
    const { local, active, wrap } = setup();
    const { container } = render(wrap(<main data-testid="map"><MapFileDrop /></main>));
    const map = screen.getByTestId('map');
    const overlay = container.querySelector('[data-slot="map-file-drop"]');
    expect(overlay).toHaveAttribute('hidden');
    const enter = dragWith('dragenter', map);
    expect(enter.defaultPrevented).toBe(true);
    expect(overlay).not.toHaveAttribute('hidden');
    expect(screen.getByText(/Drop GeoJSON, KML, GPX or zipped shapefiles/)).toBeInTheDocument();
    expect(dragWith('dragover', map).defaultPrevented).toBe(true);

    const drop = dragWith('drop', map, [geojson('places.geojson'), new File(['x'], 'big.gpkg')]);
    expect(drop.defaultPrevented).toBe(true);
    expect(overlay).toHaveAttribute('hidden');
    await settle();
    const views = local.getSnapshot();
    expect(views.map((v) => v.title.en)).toEqual(['places']);
    expect(active.getSnapshot()).toEqual([views[0]?.id]);
    // One job: started, then ended, each previewed; the refused file said with its reason.
    expect(toastTitles()).toEqual(['Adding 2 files to the map', 'places added to the map, kept in this browser only']);
    const job = notificationCenter.getSnapshot().notes.find((n) => n.title.startsWith('places added'));
    expect(job).toMatchObject({ state: 'done', level: 'warning' });
    expect(job?.description).toContain('big.gpkg: not a GeoJSON');
    expect(job?.lines.map((l) => l.text)).toEqual(['places.geojson: 1 features added', expect.stringContaining('big.gpkg: not a GeoJSON')]);
  });

  it('ignores drags without files (text, a view row)', () => {
    const { wrap } = setup();
    const { container } = render(wrap(<main data-testid="map"><MapFileDrop /></main>));
    const event = new Event('dragenter', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { types: ['text/plain'], files: [] } });
    act(() => {
      screen.getByTestId('map').dispatchEvent(event);
    });
    expect(event.defaultPrevented).toBe(false);
    expect(container.querySelector('[data-slot="map-file-drop"]')).toHaveAttribute('hidden');
  });

  it('never lets a file dropped off the map open in the tab', () => {
    const { wrap } = setup();
    render(wrap(<><main data-testid="map"><MapFileDrop /></main><aside data-testid="panel" /></>));
    const outside = dragWith('drop', screen.getByTestId('panel'), [geojson('a.geojson')]);
    expect(outside.defaultPrevented).toBe(true);
  });

  it('sums up a batch: one message for the added files, one for the refused ones', async () => {
    const { local, wrap } = setup();
    render(wrap(<main data-testid="map"><MapFileDrop /></main>));
    dragWith('drop', screen.getByTestId('map'), [geojson('a.geojson'), geojson('b.geojson'), new File(['x'], 'c.txt'), new File(['{'], 'd.geojson')]);
    await settle();
    expect(local.getSnapshot()).toHaveLength(2);
    const done = getToasts().find((t) => t.title === '2 files added to the map');
    expect(done?.description).toContain('c.txt: not a GeoJSON');
    expect(done?.description).toContain('d.geojson: the file cannot be read');
  });

  it('says a project is needed', async () => {
    const { local, wrap } = setup(null);
    render(wrap(<main data-testid="map"><MapFileDrop /></main>));
    dragWith('drop', screen.getByTestId('map'), [geojson('a.geojson')]);
    await settle();
    expect(local.getSnapshot()).toEqual([]);
    expect(toastTitles()).toContain('Open a project to add files to the map');
  });
});

describe('AddLocalFilesButton', () => {
  it('opens a file picker for the formats read, and adds the picked files', async () => {
    const { local, wrap } = setup();
    const { container } = render(wrap(<AddLocalFilesButton />));
    const input = container.querySelector<HTMLInputElement>('[data-slot="local-files-input"]');
    expect(input).toHaveAttribute('accept', '.geojson,.json,.kml,.gpx,.zip');
    expect(input).toHaveAttribute('multiple');
    fireEvent.change(input as HTMLInputElement, { target: { files: [geojson('lakes.json')] } });
    await settle();
    expect(local.getSnapshot().map((v) => v.title.en)).toEqual(['lakes']);
  });

  it('is unavailable with its reason, outside a project', () => {
    const { wrap } = setup(null);
    render(wrap(<AddLocalFilesButton reason="Open a project" />));
    expect(screen.getByRole('button', { name: 'Add files to the map' })).toHaveAttribute('aria-disabled', 'true');
  });
});
