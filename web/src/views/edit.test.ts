// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it, vi } from 'vitest';

import {
  createViewEditApi,
  decodeForm,
  generalBody,
  generalErrors,
  type GeneralDraft,
} from './edit';

const answer = {
  view: {
    id: 'V',
    versionId: '12',
    type: 'vt',
    projectId: 'P',
    readers: ['self', 'public'],
    editorGroups: ['self', 'publishers'],
    data: {
      title: { en: 'Lakes', fr: 3, it: 'Laghi' },
      abstract: { en: 'About' },
      projects: ['Q', 4],
      style: { rules: [] },
    },
  },
  editors: ['7', 8],
  members: [{ id: '7', email: 'a@mapx.test' }, { id: 9 }],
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
      projects: ['Q'],
      readers: ['public'],
      editorGroups: ['self', 'publishers'],
      editors: ['7'],
    } satisfies GeneralDraft);
    expect(form?.members).toEqual([{ id: '7', email: 'a@mapx.test' }]);
    expect(form?.projects).toEqual([{ id: 'Q', title: { en: 'Quiet' } }]);
    expect(form?.data).toEqual(answer.view.data);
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
  it('requires an English title, within the legacy limits', () => {
    expect(generalErrors(draft)).toEqual({});
    expect(generalErrors({ ...draft, title: { en: '  ', fr: 'Lacs' } })).toEqual({
      'title.en': 'app_view_edit_title_required',
    });
    expect(generalErrors({ ...draft, title: { en: 'x'.repeat(301) } })).toEqual({
      'title.en': 'app_view_edit_too_long',
    });
    expect(generalErrors({ ...draft, abstract: { fr: 'x'.repeat(5001) } })).toEqual({
      'abstract.fr': 'app_view_edit_too_long',
    });
  });
});

describe('generalBody', () => {
  it('sends the section with the version, the readers with self', () => {
    const body = generalBody('12', {
      title: { en: ' Lakes ', fr: '' },
      abstract: { en: 'About' },
      projects: ['Q'],
      readers: ['public'],
      editorGroups: ['publishers'],
      editors: ['7'],
    });
    expect(body).toEqual({
      versionId: '12',
      title: { en: 'Lakes' },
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

  it('returns the saved view', async () => {
    const fetchFn = vi.fn(() => json(200, { view: answer.view }));
    const api = createViewEditApi(fetchFn as unknown as typeof fetch);
    expect(await api.save('P', 'V', { versionId: '12' })).toEqual({ ok: true, view: answer.view });
    expect(fetchFn).toHaveBeenCalledWith(
      '/api/projects/P/views/V',
      expect.objectContaining({ method: 'PUT', body: JSON.stringify({ versionId: '12' }) }),
    );
  });
});
