// SPDX-License-Identifier: GPL-3.0-or-later
import {
  createSettingsApi,
  decodeSettings,
  errorKey,
  formLanguages,
  localErrors,
  toBody,
} from './settings';

const ANSWER = {
  id: 'P',
  title: { en: 'Alps', fr: 'Alpes', bad: 3 },
  description: { en: 'Mountains' },
  topics: ['environment', 7],
  alias: null,
  orgName: 'UNEP/GRID',
  orgContactName: null,
  orgContactEmail: null,
  termsOfUse: null,
  theme: 'color_dark',
  countries: ['CHE'],
  mapPosition: {
    z: 5.5,
    lat: 46.2,
    lng: 6.1,
    bearing: -20,
    n: 48,
    s: 44,
    e: 11,
    w: 2,
    fitToBounds: true,
  },
  mapProjection: { name: 'globe', disableGlobe: true },
  mapBoundaryType: 'wmo',
  isPublic: true,
  allowJoin: false,
  modifiedAt: '2024-05-06T07:08:09+00:00',
};

describe('decodeSettings and toBody', () => {
  it('reads an answer into a draft and back into the same body', () => {
    const d = decodeSettings(ANSWER);
    if (!d) throw new Error('decoded');
    expect(d.title).toEqual({ en: 'Alps', fr: 'Alpes' });
    expect(d.topics).toEqual(['environment']);
    expect(d.alias).toBe('');
    expect(d.position).toMatchObject({
      z: '5.5',
      lat: '46.2',
      lng: '6.1',
      bearing: '-20',
      pitch: '',
    });
    expect(d.projection).toBe('globe');
    expect(localErrors(d)).toEqual({});
    expect(toBody(d)).toEqual({
      title: { en: 'Alps', fr: 'Alpes' },
      description: { en: 'Mountains' },
      topics: ['environment'],
      alias: '',
      orgName: 'UNEP/GRID',
      orgContactName: '',
      orgContactEmail: '',
      termsOfUse: '',
      theme: 'color_dark',
      countries: ['CHE'],
      mapPosition: {
        z: 5.5,
        lat: 46.2,
        lng: 6.1,
        bearing: -20,
        n: 48,
        s: 44,
        e: 11,
        w: 2,
        fitToBounds: true,
        useMaxBounds: false,
      },
      mapProjection: { name: 'globe', disableGlobe: true },
      mapBoundaryType: 'wmo',
      isPublic: true,
      allowJoin: false,
      modifiedAt: '2024-05-06T07:08:09+00:00',
      language: 'en',
    });
    expect(toBody(d, 'fr').language).toBe('fr');
  });

  it('falls back on unknown shapes and refuses a non-object', () => {
    const d = decodeSettings({
      id: 'P',
      mapProjection: { name: 'polar' },
      mapBoundaryType: 'x',
      mapPosition: 'no',
    });
    expect(d?.projection).toBe('mercator');
    expect(d?.boundaryType).toBe('un');
    expect(d && toBody(d).mapPosition).toBeNull();
    expect(decodeSettings(null)).toBeNull();
    expect(decodeSettings({ title: {} })).toBeNull();
  });

  it('flags numbers that do not parse and an extent missing where it is used', () => {
    const d = decodeSettings({ ...ANSWER, mapPosition: null });
    if (!d) throw new Error('decoded');
    d.position.pitch = '10';
    expect(localErrors(d)).toEqual({});
    d.position = { ...d.position, lat: 'north' };
    d.useMaxBounds = true;
    d.position.n = '10';
    expect(localErrors(d)).toEqual({
      'mapPosition.lat': 'invalid',
      'mapPosition.s': 'required',
      'mapPosition.e': 'required',
      'mapPosition.w': 'required',
    });
  });

  it('reads the legacy `zoom` of a position as its zoom', () => {
    const d = decodeSettings({ ...ANSWER, mapPosition: { lat: 0, lng: 0, zoom: 1 } });
    expect(d?.position.z).toBe('1');
    expect(d && toBody(d).mapPosition).toEqual({
      z: 1,
      lat: 0,
      lng: 0,
      fitToBounds: false,
      useMaxBounds: false,
    });
  });
});

describe('errorKey', () => {
  it('maps API field errors to the legacy messages', () => {
    expect(errorKey('title.en', 'required')).toBe('error_title_short');
    expect(errorKey('title.fr', 'taken')).toBe('error_title_exists');
    expect(errorKey('description.en', 'too_long')).toBe('error_description_long');
    expect(errorKey('alias', 'taken')).toBe('error_project_alias_not_valid');
    expect(errorKey('isPublic', 'default_must_be_public')).toBe('error_project_default_not_public');
    expect(errorKey('title.xx', 'unknown_language')).toBe('app_field_unknown_language');
    expect(errorKey('mapPosition.z', 'invalid')).toBe('app_field_invalid');
    expect(errorKey('mapPosition.n', 'required')).toBe('app_field_required');
  });
});

describe('formLanguages', () => {
  it('puts English and the interface language first', () => {
    expect(formLanguages('fr')).toEqual({
      main: ['en', 'fr'],
      other: ['es', 'ru', 'zh', 'ar', 'de', 'bn', 'fa', 'ps'],
    });
    expect(formLanguages('en').main).toEqual(['en']);
  });
});

describe('createSettingsApi', () => {
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

  it('reads and saves with the session cookie', async () => {
    const fetchFn = vi.fn(async () => json(200, ANSWER));
    const api = createSettingsApi(fetchFn);
    const d = await api.get('P/1');
    expect(fetchFn).toHaveBeenCalledWith('/api/projects/P%2F1/settings', {
      credentials: 'same-origin',
    });
    if (!d) throw new Error('read');
    const saved = await api.save('P', d);
    expect(saved).toMatchObject({ ok: true });
    expect(fetchFn).toHaveBeenLastCalledWith(
      '/api/projects/P/settings',
      expect.objectContaining({ method: 'PUT', body: JSON.stringify(toBody(d, 'en')) }),
    );
  });

  it('answers field errors, conflicts and failures', async () => {
    const d = decodeSettings(ANSWER);
    if (!d) throw new Error('decoded');
    const cases: [Response | Error, unknown][] = [
      [
        json(422, { error: 'invalid', fields: { 'title.en': 'taken' } }),
        { ok: false, error: 'invalid', fields: { 'title.en': 'taken' } },
      ],
      [json(409, { error: 'conflict' }), { ok: false, error: 'conflict' }],
      [json(403, { error: 'forbidden' }), { ok: false, error: 'failed' }],
      [new Error('offline'), { ok: false, error: 'failed' }],
    ];
    for (const [answer, expected] of cases) {
      const api = createSettingsApi(
        vi.fn(async () => (answer instanceof Error ? Promise.reject(answer) : answer)),
      );
      await expect(api.save('P', d)).resolves.toEqual(expected);
    }
    await expect(createSettingsApi(vi.fn(async () => json(403, {}))).get('P')).resolves.toBeNull();
  });
});
