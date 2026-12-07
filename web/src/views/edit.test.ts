// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';

import {
  createViewEditApi,
  decodeForm,
  hostedColumns,
  generalBody,
  decodeSource,
  decodeSourceInfo,
  generalErrors,
  changedGeneral,
  changedRaster,
  changedSource,
  decodeRaster,
  rasterErrors,
  sampleTile,
  urlOk,
  sourceBody,
  sourceErrors,
  type GeneralDraft,
} from './edit';

const answer = {
  view: {
    id: 'V',
    versionId: '12',
    type: 'vt',
    projectId: 'P',
    readers: ['self', 'public', 'nobody'],
    editorGroups: ['self', 'publishers'],
    data: {
      title: { en: 'Lakes', fr: 3, it: 'Laghi' },
      abstract: { en: 'About' },
      projects: ['Q', 4, 'S'],
    },
  },
  editors: [{ id: '7', email: 'a@mapx.test' }, { id: '8', email: null }, { email: 'x' }],
  projects: [{ id: 'Q', title: { en: 'Quiet' } }, { title: {} }],
};

describe('decodeForm', () => {
  it('keeps what the editor shows, strings only', () => {
    const form = decodeForm(answer);
    expect(form).not.toBeNull();
    expect(form?.versionId).toBe('12');
    expect(form?.type).toBe('vt');
    expect(form?.draft).toEqual({
      title: { en: 'Lakes', it: 'Laghi' },
      abstract: { en: 'About' },
      // In the stored order; one the answer does not name keeps its id.
      projects: [
        { id: 'Q', title: { en: 'Quiet' } },
        { id: 'S', title: {} },
      ],
      readers: ['self', 'public'],
      editorGroups: ['self', 'publishers'],
      editors: [
        { id: '7', email: 'a@mapx.test' },
        { id: '8', email: null },
      ],
    } satisfies GeneralDraft);
  });

  it('refuses an answer without a view or a version', () => {
    expect(decodeForm(null)).toBeNull();
    expect(decodeForm({ view: { id: 'V', type: 'vt' } })).toBeNull();
    expect(decodeForm({ view: { id: 'V', versionId: '1', type: 'xx' } })).toBeNull();
  });
});

describe('generalErrors', () => {
  const draft: GeneralDraft = {
    title: { en: 'Lakes' },
    abstract: {},
    projects: [],
    readers: [],
    editorGroups: [],
    editors: [],
  };
  it('requires an English title, within the legacy limits (in characters)', () => {
    expect(generalErrors(draft)).toEqual({});
    expect(generalErrors({ ...draft, title: { en: '  ', fr: 'Lacs' } })).toEqual({
      'title.en': 'app_view_edit_title_required',
    });
    expect(generalErrors({ ...draft, title: { en: 'x'.repeat(301) } })).toEqual({
      'title.en': 'app_view_edit_too_long',
    });
    // 300 characters outside the basic plane: 600 UTF-16 units, still allowed.
    expect(generalErrors({ ...draft, title: { en: '𝄞'.repeat(300) } })).toEqual({});
    expect(generalErrors({ ...draft, abstract: { fr: 'x'.repeat(5001) } })).toEqual({
      'abstract.fr': 'app_view_edit_too_long',
    });
  });
});

describe('generalBody', () => {
  it('sends the section with the version, groups in legacy order', () => {
    const body = generalBody('12', {
      title: { en: ' Lakes ', fr: '' },
      abstract: { en: 'About' },
      projects: [{ id: 'Q', title: {} }],
      readers: ['public', 'self'],
      editorGroups: ['publishers'],
      editors: [{ id: '7', email: null }],
    });
    expect(body).toEqual({
      versionId: '12',
      // As written: blank entries and spaces stay (legacy views save back equal).
      title: { en: ' Lakes ', fr: '' },
      abstract: { en: 'About' },
      projects: ['Q'],
      readers: ['self', 'public'],
      editorGroups: ['publishers'],
      editors: ['7'],
    });
  });
});

describe('createViewEditApi', () => {
  const json = (status: number, body: unknown) =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));

  it('loads the form of a view', async () => {
    const fetchFn = vi.fn(() => json(200, answer));
    const api = createViewEditApi(fetchFn as unknown as typeof fetch);
    const form = await api.load('P', 'V a', new AbortController().signal);
    expect(form?.versionId).toBe('12');
    expect(fetchFn).toHaveBeenCalledWith(
      '/api/projects/P/views/V%20a/edit',
      expect.objectContaining({ credentials: 'same-origin' }),
    );
  });

  it('searches projects and members', async () => {
    const fetchFn = vi.fn((url: string) =>
      url.includes('/edit/projects')
        ? json(200, { projects: [{ id: 'Q', title: { en: 'Quiet' } }, 3] })
        : json(403, { error: 'forbidden' }),
    );
    const api = createViewEditApi(fetchFn as unknown as typeof fetch);
    const signal = new AbortController().signal;
    expect(await api.searchProjects('P', 'V', 'qu ét', signal)).toEqual([
      { id: 'Q', title: { en: 'Quiet' } },
    ]);
    expect(fetchFn).toHaveBeenCalledWith(
      '/api/projects/P/views/V/edit/projects?q=qu%20%C3%A9t',
      expect.anything(),
    );
    // A refusal of the member search is said by the picker, not hidden.
    await expect(
      api.members(
        'P',
        'V',
        { text: 'ann', filters: { role: 'publisher' }, sort: '', offset: 20 },
        signal,
      ),
    ).rejects.toThrow('member search: 403');
    expect(fetchFn).toHaveBeenLastCalledWith(
      '/api/projects/P/views/V/edit/members?q=ann&role=publisher&offset=20',
      expect.anything(),
    );
  });

  it('says why a save failed', async () => {
    const cases: [number, unknown, string][] = [
      [409, { error: 'stale' }, 'stale'],
      [403, { error: 'forbidden' }, 'forbidden'],
      [401, { error: 'sign_in_required' }, 'forbidden'],
      [400, { error: 'bad_projects' }, 'bad_projects'],
      [500, {}, 'failed'],
    ];
    for (const [status, body, error] of cases) {
      const api = createViewEditApi((() => json(status, body)) as unknown as typeof fetch);
      expect(await api.save('P', 'V', { versionId: '1' })).toEqual({ ok: false, error });
    }
    const api = createViewEditApi((() =>
      Promise.reject(new Error('x'))) as unknown as typeof fetch);
    expect(await api.save('P', 'V', {})).toEqual({ ok: false, error: 'failed' });
  });

  it('returns the saved version', async () => {
    const fetchFn = vi.fn(() => json(200, { versionId: '13' }));
    const api = createViewEditApi(fetchFn as unknown as typeof fetch);
    expect(await api.save('P', 'V', { versionId: '12' })).toEqual({ ok: true, versionId: '13' });
    expect(fetchFn).toHaveBeenCalledWith(
      '/api/projects/P/views/V',
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ versionId: '12' }) }),
    );
  });
});

describe('the source section', () => {
  it('reads the stored source of a vector view, only for vector views', () => {
    const data = {
      source: { layerInfo: { name: 'mx_lakes', maskName: 'mx_zone' } },
      attribute: { name: 'depth', names: ['depth', 'name', 'name', 3] },
    };
    expect(decodeSource(data)).toEqual({
      layer: { id: 'mx_lakes', title: {} },
      attribute: 'depth',
      attributes: ['name'],
      mask: { id: 'mx_zone', title: {} },
      geometry: '',
    });
    expect(decodeSource({})).toEqual({
      layer: null,
      attribute: '',
      attributes: [],
      mask: null,
      geometry: '',
    });
    expect(decodeForm({ ...answer, view: { ...answer.view, type: 'rt' } })?.source).toBeNull();
    expect(decodeForm(answer)?.source).not.toBeNull();
    // Titles of the layer and mask in use come with the answer.
    const titled = decodeForm({
      ...answer,
      view: { ...answer.view, data: { ...answer.view.data, ...data } },
      sources: [{ id: 'mx_lakes', title: { en: 'Lakes' } }],
    });
    expect(titled?.source?.layer).toEqual({ id: 'mx_lakes', title: { en: 'Lakes' } });
    expect(titled?.source?.mask).toEqual({ id: 'mx_zone', title: {} });
  });

  it('decodes a layer, refusing unknown kinds', () => {
    expect(
      decodeSourceInfo({
        geometry: { kind: 'line', count: 2 },
        attributes: [{ name: 'n', type: 'number' }, { name: 'x' }, 4],
      }),
    ).toEqual({
      geometry: { kind: 'line', count: 2, kinds: [{ kind: 'line', count: 2 }] },
      attributes: [
        { name: 'n', type: 'number' },
        { name: 'x', type: 'string' },
      ],
    });
    expect(decodeSourceInfo({ geometry: { kind: 'collection', count: 1 } })?.geometry).toBeNull();
    expect(decodeSourceInfo(null)).toBeNull();
  });

  it('checks and sends a choice; nothing without a layer', () => {
    const d = {
      layer: { id: 'mx_a', title: {} },
      attribute: '',
      attributes: ['x'],
      mask: { id: 'mx_a', title: {} },
      geometry: '',
    };
    expect(sourceErrors(d)).toEqual({
      'source.attribute': 'app_view_edit_attribute_required',
      'source.mask': 'app_view_edit_mask_same',
    });
    expect(sourceBody({ ...d, attribute: 'x', mask: null })).toEqual({
      layer: 'mx_a',
      attribute: 'x',
      attributes: [],
      mask: null,
      geometry: null,
    });
    expect(sourceBody({ ...d, layer: null })).toBeNull();
    expect(sourceErrors({ ...d, layer: null })).toEqual({});
  });

  it('searches sources and reads one', async () => {
    const fetchFn = vi.fn(async (url: string) =>
      url.includes('/edit/sources/')
        ? new Response(JSON.stringify({ geometry: null, attributes: [] }))
        : new Response(
            JSON.stringify({ items: [{ id: 'mx_a', title: { en: 'A' } }], total: 1, next: null }),
          ),
    );
    const api = createViewEditApi(fetchFn as unknown as typeof fetch);
    const signal = new AbortController().signal;
    const found = await api.sources(
      { project: 'P' },
      { text: 'a', filters: {}, sort: 'title', offset: 0 },
      signal,
    );
    expect(found.items.map((s) => s.id)).toEqual(['mx_a']);
    expect(fetchFn).toHaveBeenLastCalledWith(
      '/api/projects/P/sources/search?q=a',
      expect.anything(),
    );
    expect(await api.sourceInfo('P', 'V', 'mx_a', signal)).toEqual({
      geometry: null,
      attributes: [],
    });
    expect(fetchFn).toHaveBeenLastCalledWith(
      '/api/projects/P/views/V/edit/sources/mx_a',
      expect.anything(),
    );
  });
});

describe('changedSource', () => {
  const loaded = {
    layer: { id: 'mx_a', title: {} },
    attribute: 'x',
    attributes: [],
    mask: null,
    geometry: 'point',
  };
  it('sends the source only when it changed, and never clears a layer in use', () => {
    expect(changedSource(loaded, loaded)).toBeNull();
    expect(
      changedSource({ ...loaded, layer: { id: 'mx_a', title: { en: 'A' } } }, loaded),
    ).toBeNull();
    expect(changedSource({ ...loaded, attributes: ['y'] }, loaded)).toMatchObject({
      layer: 'mx_a',
      attributes: ['y'],
      geometry: 'point',
    });
    expect(changedSource(null, null)).toBeNull();
    expect(sourceErrors({ ...loaded, layer: null }, loaded)).toEqual({
      'source.layer': 'app_view_edit_layer_required',
    });
    // A view that never had a layer may stay without one.
    expect(sourceErrors({ ...loaded, layer: null }, { ...loaded, layer: null })).toEqual({});
  });
});

describe('the raster section', () => {
  const data = {
    source: {
      tiles: ['https://x.org/wms?bbox={bbox-epsg-3857}', 'https://x.org/wms?bbox={bbox-epsg-3857}'],
      legend: 'https://x.org/l.png',
      tileSize: 256,
      useMirror: true,
      legendTitles: { en: 'Cover', fr: 3 },
      metadataId: 'mx_meta',
    },
  };
  it('reads a stored raster source, the metadata titled from the answer', () => {
    expect(decodeRaster(data, [{ id: 'mx_meta', title: { en: 'Meta' } }])).toEqual({
      tiles: 'https://x.org/wms?bbox={bbox-epsg-3857}',
      legend: 'https://x.org/l.png',
      tileSize: 256,
      useMirror: true,
      legendTitles: { en: 'Cover' },
      metadata: { id: 'mx_meta', title: { en: 'Meta' } },
    });
    expect(decodeRaster({})).toMatchObject({ tiles: '', tileSize: 512, metadata: null });
    expect(decodeForm({ ...answer, view: { ...answer.view, type: 'rt' } })?.raster).not.toBeNull();
    expect(decodeForm(answer)?.raster).toBeNull();
  });

  it('checks URLs as the API does, and sends only a change', () => {
    expect(urlOk('https://x.org/{z}/{x}/{y}.png')).toBe(true);
    for (const bad of [
      'javascript:x',
      'https://u:p@x.org',
      'https://x.org/a b',
      'https:\\\\x.org/a',
      '//x.org/a',
    ])
      expect(urlOk(bad)).toBe(false);
    const d = decodeRaster(data);
    expect(rasterErrors(d)).toEqual({});
    expect(rasterErrors({ ...d, tiles: ' ' })).toEqual({
      'raster.tiles': 'app_view_edit_tiles_required',
    });
    expect(rasterErrors({ ...d, legend: 'nope' })).toEqual({
      'raster.legend': 'app_view_edit_bad_url',
    });
    expect(changedRaster(d, d)).toBeNull();
    expect(rasterErrors({ ...d, metadata: null }, d)).toEqual({
      'raster.metadata': 'app_view_edit_metadata_required',
    });
    expect(decodeRaster({ source: { tiles: ['https://x.org/t'], tileSize: '256' } }).tileSize).toBe(
      256,
    );
    expect(changedRaster({ ...d, tileSize: 512 }, d)).toMatchObject({
      tileSize: 512,
      metadataId: 'mx_meta',
    });
  });

  it('makes the zoom 0 tile of a template', () => {
    expect(sampleTile('https://x.org/wms?bbox={bbox-epsg-3857}&w=256')).toBe(
      'https://x.org/wms?bbox=-20037508.34,-20037508.34,20037508.34,20037508.34&w=256',
    );
    expect(sampleTile('https://x.org/{z}/{x}/{y}.png')).toBe('https://x.org/0/0/0.png');
  });
});

describe('changedGeneral', () => {
  it('sends the General part only when it changed', () => {
    const form = decodeForm(answer);
    if (!form) throw new Error('form');
    expect(changedGeneral('12', form.draft, form.draft)).toBeNull();
    // A legacy view without an English title: untouched, nothing is checked nor sent.
    const french = { ...form.draft, title: { fr: 'Lacs' } };
    expect(changedGeneral('12', french, french)).toBeNull();
    expect(
      changedGeneral('12', { ...form.draft, abstract: { en: 'New' } }, form.draft),
    ).toMatchObject({
      versionId: '12',
      abstract: { en: 'New' },
    });
  });
});

describe('the archive of a PMTiles view', () => {
  const vp = {
    view: {
      id: 'V',
      versionId: '3',
      type: 'vp',
      data: { source: { type: 'pmtiles', id: 'mx_s', layer: 'tiny', tileType: 'mvt' } },
    },
    layers: [
      { id: 'tiny', geometry: 'point', fields: { name: 'String', value: 'Number', ok: 'Boolean' } },
      { id: 'roads', geometry: null, fields: {} },
      { id: 3 },
      'junk',
    ],
  };

  it('lists the layers of the archive for vp views only', () => {
    const form = decodeForm(vp);
    expect(form?.hosted).toEqual({
      layer: 'tiny',
      layers: [
        {
          id: 'tiny',
          geometry: 'point',
          fields: { name: 'String', value: 'Number', ok: 'Boolean' },
        },
        { id: 'roads', geometry: null, fields: {} },
      ],
    });
    expect(decodeForm({ ...vp, view: { ...vp.view, type: 'vt' } })?.hosted).toBeNull();
  });

  it('offers the fields of a layer as columns, numbers or texts', () => {
    const form = decodeForm(vp);
    expect(hostedColumns(form?.hosted ?? null, 'tiny')).toEqual([
      { name: 'name', type: 'string' },
      { name: 'value', type: 'number' },
      { name: 'ok', type: 'string' },
    ]);
    expect(hostedColumns(form?.hosted ?? null, 'nope')).toEqual([]);
    expect(hostedColumns(null, 'tiny')).toEqual([]);
  });
});

describe('the bands of a hosted raster view', () => {
  const vr = {
    view: {
      id: 'V',
      versionId: '2',
      type: 'vr',
      data: { source: { type: 'cog', id: 'mx_c' }, style: { mode: 'band', palette: 'viridis' } },
    },
    cog: {
      zoom: 9,
      bands: [
        {
          type: 'Float32',
          interp: 'Gray',
          nodata: -9999,
          min: 1,
          max: 9,
          mean: 5,
          std: 2,
          hist: { min: 1, max: 9, counts: [3, 0, 7] },
        },
        { type: 'Byte', interp: 'Alpha', nodata: null },
        'junk',
      ],
    },
  };

  it('reads the bands and their statistics, for vr views only', () => {
    expect(decodeForm(vr)?.cog).toEqual({
      bands: [
        {
          type: 'Float32',
          interp: 'Gray',
          nodata: -9999,
          stats: { min: 1, max: 9, mean: 5, std: 2 },
          hist: { min: 1, max: 9, counts: [3, 0, 7] },
        },
        { type: 'Byte', interp: 'Alpha', nodata: null, stats: null, hist: null },
      ],
    });
    expect(decodeForm({ ...vr, cog: null })?.cog).toEqual({ bands: [] });
    expect(decodeForm({ ...vr, view: { ...vr.view, type: 'vp' } })?.cog).toBeNull();
  });
});
