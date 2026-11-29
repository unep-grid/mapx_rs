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

  it('searches projects and members, empty on a refusal', async () => {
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
    expect(await api.searchMembers('P', 'V', 'ann', signal)).toEqual([]);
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
