// SPDX-License-Identifier: GPL-3.0-or-later
// The decoder against the documents the importer can produce: the outputs of
// `view_data` in crates/importer/src/normalise.rs tests, plus keys the
// normaliser does not check (title, geometry, source).
import { decodeExtent, decodeI18n, decodeStrings, decodeView, decodeViews } from './decode';
import { HAND_WRITTEN } from './fixture';

const row = (data: unknown, extra: Record<string, unknown> = {}) => ({
  id: 'MX-1',
  versionId: '12',
  type: 'vt',
  projectId: null,
  editorId: null,
  modifiedAt: null,
  readers: [],
  editorGroups: [],
  data,
  ...extra,
});

const empty = {
  title: {},
  abstract: {},
  collections: [],
  extent: null,
  isPublic: false,
  vector: null,
  raster: null,
  projectId: null,
  modifiedAt: null,
  editable: false,
  metadataCheck: null,
  dashboard: null,
};

describe('decodeView: importer outputs', () => {
  it('view_data(null) gives {}: no title, no collection, no extent', () => {
    expect(decodeView(row({}))).toEqual({ id: 'MX-1', versionId: '12', type: 'vt', ...empty });
  });

  it('view_data converts trivial shapes', () => {
    const data = {
      abstract: {},
      style: {},
      classes: ['rsk'],
      collections: [],
      projects: ['p1'],
      source: { allowDownload: false },
      attribute: {},
      title: { en: 't' },
    };
    expect(decodeView(row(data))).toMatchObject({
      title: { en: 't' },
      collections: [],
      extent: null,
    });
  });

  it('view_data keeps canonical shapes, without title or collections', () => {
    const data = {
      abstract: { en: 'a' },
      style: { rules: [] },
      classes: ['a'],
      source: { allowDownload: true },
      attribute: { type: 'number' },
    };
    expect(decodeView(row(data))).toMatchObject(empty);
  });

  it('view_data preserves unexpected values under _legacy', () => {
    const data = {
      abstract: {},
      classes: ['a'],
      attribute: {},
      _legacy: { abstract: ['x'], classes: [1, 'a'], 'attribute.type': 3 },
    };
    expect(decodeView(row(data))).toMatchObject(empty);
  });

  it('a non-object document is kept under _legacy[""]', () => {
    expect(decodeView(row({ _legacy: { '': [1] } }))).toMatchObject(empty);
  });

  it('abstract with arbitrary object values is ignored', () => {
    expect(decodeView(row({ abstract: { en: { nested: 1 } }, title: { en: 'T' } }))).toMatchObject({
      title: { en: 'T' },
    });
  });
});

describe('decodeView: unchecked keys', () => {
  it('keeps only non-blank string texts under language tags', () => {
    expect(
      decodeI18n({
        en: 42,
        fr: '  Lac ',
        it: 'Lago',
        de: '',
        es: null,
        'pt-BR': 'Lagoa',
        'not a tag': 'x',
      }),
    ).toEqual({ fr: 'Lac', it: 'Lago', 'pt-BR': 'Lagoa' });
    for (const bad of ['title', 42, null, [], ['en']]) expect(decodeI18n(bad)).toEqual({});
    expect(decodeView(row({ title: { en: 42 } }))).toMatchObject(empty);
  });

  it('marks a view public only when its readers hold the public group', () => {
    expect(decodeView(row({}, { readers: ['public', 'members'] }))?.isPublic).toBe(true);
    for (const readers of [[], ['members', 'publishers'], 'public', null, undefined]) {
      expect(decodeView(row({}, { readers }))?.isPublic).toBe(false);
    }
  });

  it('reads a stored dashboard by its sizes only, any type', () => {
    const data = { dashboard: { widgets: [{ script: 'function handler() {}', width: 200 }] } };
    expect(decodeView(row(data))?.dashboard?.widgets).toEqual([
      { key: 'legacy-0', kind: 'legacy', width: 'md', height: 'sm' },
    ]);
  });

  it('keeps string collections only', () => {
    expect(decodeStrings([1, ' a ', '', '  ', null, 'b'])).toEqual(['a', 'b']);
    expect(decodeStrings('a')).toEqual([]);
    expect(decodeView(row({ collections: ['', 3, 'Water'] }))?.collections).toEqual(['Water']);
  });

  it('accepts a valid extent only', () => {
    const ok = { lng1: -10, lat1: -5, lng2: 10, lat2: 5 };
    expect(decodeExtent({ extent: ok })).toEqual(ok);
    for (const bad of [
      null,
      'polygon',
      {},
      { extent: null },
      { extent: { ...ok, lng1: '-10' } },
      { extent: { ...ok, lat2: Number.NaN } },
      { extent: { ...ok, lng2: 200 } },
      { extent: { ...ok, lat1: -91 } },
      { extent: { ...ok, lng1: 20 } },
      { extent: { lng1: 1, lat1: 1 } },
    ]) {
      expect(decodeExtent(bad)).toBeNull();
    }
    expect(decodeView(row({ geometry: { extent: { lng1: 'x' } } }))?.extent).toBeNull();
  });

  it('keeps a bigint version id above Number.MAX_SAFE_INTEGER exactly, as a string', () => {
    const big = '9007199254740993'; // MAX_SAFE_INTEGER + 2: not representable as a number
    expect(BigInt(big) > BigInt(Number.MAX_SAFE_INTEGER)).toBe(true);
    expect(decodeView(row({}, { versionId: big }))?.versionId).toBe(big);
    expect(decodeView(row({}, { versionId: 7 }))?.versionId).toBe('7');
    expect(decodeView(row({}, { versionId: 2 ** 60 }))?.versionId).toBe('');
  });

  it('drops rows without a usable id or type, repeated ids and non-object rows', () => {
    expect(decodeView(row({}, { id: '' }))).toBeNull();
    expect(decodeView(row({}, { id: 3 }))).toBeNull();
    expect(decodeView(row({}, { type: 'xx' }))).toBeNull();
    expect(decodeView(null)).toBeNull();
    expect(decodeView(row(null))).toMatchObject(empty);
    expect(decodeView(row([1]))).toMatchObject(empty);
    expect(decodeViews([row({}), row({}), 'x', row({}, { id: 'MX-2' })]).map((v) => v.id)).toEqual([
      'MX-1',
      'MX-2',
    ]);
    expect(decodeViews({ views: [] })).toEqual([]);
  });

  it('decodes the whole fixture without losing a view', () => {
    const items = decodeViews(HAND_WRITTEN);
    expect(items).toHaveLength(HAND_WRITTEN.length);
    expect(items.every((v) => v.extent !== null && Object.keys(v.title).length > 0)).toBe(true);
  });
});

describe('decodeView: access and metadata check', () => {
  it('keeps the project, whether the caller edits, and the check with dictionary keys only', () => {
    const check = {
      valid: false,
      issues: [
        { test: 'validate_meta_title', reasons: ['validate_meta_invalid_title', '<img>'] },
        { test: 'not a key', reasons: ['validate_meta_no_source'] },
        { test: 'validate_meta_source', reasons: ['x'] },
      ],
    };
    expect(
      decodeView(row({}, { projectId: 'P', editable: true, metadataCheck: check })),
    ).toMatchObject({
      projectId: 'P',
      editable: true,
      metadataCheck: {
        valid: false,
        issues: [{ test: 'validate_meta_title', reasons: ['validate_meta_invalid_title'] }],
      },
    });
  });

  it('reads anything else as not editable and not checked', () => {
    expect(decodeView(row({}, { editable: 'yes', metadataCheck: { valid: 'no' } }))).toMatchObject({
      editable: false,
      metadataCheck: null,
    });
  });
});
