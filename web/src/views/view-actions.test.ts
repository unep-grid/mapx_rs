// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';

import { en, translate } from '@/i18n/translate';

import { decodeView } from './decode';
import type { ViewItem } from './types';
import { actionsOf } from './view-actions';

const t = ((key: Parameters<typeof translate>[0], params?: Record<string, string | number>) =>
  translate(key, en, params)) as never;
const tools = { zoom: async () => {}, showLegend: () => {}, showIssues: () => {} };

const view = (row: Record<string, unknown>): ViewItem => {
  const v = decodeView({ id: 'V', versionId: '1', projectId: 'P', ...row });
  if (!v) throw new Error('view');
  return v;
};
const ids = (v: ViewItem, signedIn = false, project = 'P') =>
  actionsOf(
    {
      view: v,
      project,
      settingsOpen: false,
      onSettings: () => {},
      onReset: () => {},
      onTable: () => {},
      onDelete: () => {},
      onRemoveTemporary: () => {},
      tools,
    },
    'S',
    t,
    signedIn,
  ).map((a) => a.id);

const vt = {
  source: { layerInfo: { name: 'mx_src' } },
  attribute: { name: 'kind' },
  geometry: { type: 'polygon' },
};

describe('actionsOf, as legacy view_controls.js', () => {
  it('a temporary view: unlink it, import it later (publishers), never its home project', () => {
    const v = { ...view({ type: 'vt', projectId: 'Q', data: vt }), temporary: true };
    expect(ids(v, true)).toEqual([
      'zoom',
      'zoom-visible',
      'reset',
      'settings',
      'download',
      'code',
      'table',
      'share',
      'import',
      'remove-temporary',
    ]);
  });

  it('a vector view with an attribute and a geometry, read only, for a guest', () => {
    expect(ids(view({ type: 'vt', data: vt }))).toEqual([
      'zoom',
      'zoom-visible',
      'reset',
      'settings',
      'download',
      'code',
      'table',
    ]);
  });

  it('an editor, signed in: edit, dashboard, style, remove, share', () => {
    expect(ids(view({ type: 'vt', editable: true, data: vt }), true)).toEqual([
      'zoom',
      'zoom-visible',
      'reset',
      'settings',
      'download',
      'code',
      'table',
      'edit',
      'dashboard',
      'style',
      'delete',
      'share',
    ]);
  });

  it('a vector view without a declared geometry: no zoom, no style', () => {
    const v = view({ type: 'vt', editable: true, data: { ...vt, geometry: {} } });
    expect(ids(v)).not.toContain('zoom');
    expect(ids(v)).not.toContain('style');
  });

  it('a raster view zooms only from a WMS source', () => {
    expect(
      ids(
        view({
          type: 'rt',
          data: { source: { tiles: ['https://a.org/wms?service=WMS&bbox={bbox-epsg-3857}'] } },
        }),
      ),
    ).toContain('zoom');
    expect(
      ids(view({ type: 'rt', data: { source: { tiles: ['https://a.org/{z}/{x}/{y}.png'] } } })),
    ).not.toContain('zoom');
  });

  it('a shared view: no edit right here, a link to its project', () => {
    const v = view({ type: 'cc', editable: true, data: {} });
    expect(ids(v, true, 'Q')).toEqual(['reset', 'download', 'share', 'home']);
  });

  it('a story map: read, and edit for its editors', () => {
    expect(ids(view({ type: 'sm', editable: true, data: {} }), true)).toEqual([
      'story',
      'edit-story',
      'edit',
      'delete',
      'share',
    ]);
  });

  it('unavailable actions say why', () => {
    const code = actionsOf(
      {
        view: view({ type: 'vt', data: vt }),
        project: 'P',
        settingsOpen: false,
        onSettings: () => {},
        onReset: () => {},
        onTable: () => {},
        tools,
      },
      'S',
      t,
      false,
    ).find((a) => a.id === 'code');
    expect(code).toMatchObject({ disabled: true, hint: 'Not available yet' });
  });
});

describe('actionsOf, local views', () => {
  it('a dropped file: zoom, reset and removal from this browser, whoever looks', async () => {
    const { localViewItem } = await import('@/local-views/store');
    const v = localViewItem({
      id: 'MX-GJ-A',
      project: 'P',
      title: 'a',
      data: {
        geometry: 'point',
        extent: [0, 0, 1, 1],
        attributes: [],
        count: 0,
        filename: 'a.geojson',
        addedAt: 1,
      },
    });
    const out = actionsOf(
      {
        view: v,
        project: 'P',
        settingsOpen: false,
        onSettings: () => {},
        onReset: () => {},
        onTable: () => {},
        onRemoveLocal: () => {},
        tools,
      },
      'S',
      t,
      true,
    );
    expect(out.map((a) => a.id)).toEqual(['zoom', 'reset', 'remove-local']);
    expect(out.every((a) => !a.disabled)).toBe(true);
  });
});

describe('the code action', () => {
  const cc = view({ type: 'cc', editable: true, data: {} });
  const withCode = (developer: boolean, v = cc) =>
    actionsOf(
      {
        view: v,
        project: 'P',
        settingsOpen: false,
        onSettings: () => {},
        onReset: () => {},
        onTable: () => {},
        onEditCode: () => {},
        tools,
      },
      'S',
      t,
      true,
      developer,
    ).find((a) => a.id === 'edit-code');
  it('opens the code window of a custom code view, for developers only', () => {
    expect(withCode(true)).toMatchObject({ label: 'Edit code' });
    expect(withCode(true)?.disabled).toBeFalsy();
    expect(withCode(false)).toBeUndefined();
    expect(withCode(true, view({ type: 'vt', editable: true, data: vt }))).toBeUndefined();
  });
});
