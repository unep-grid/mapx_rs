// SPDX-License-Identifier: GPL-3.0-or-later
// The view editor's client (docs/views.md, "Editing a view"): reads what
// the editor needs (`GET .../edit`), checks a draft as the API does, and
// saves a section (`PUT`) with the version it was made from. Answers are
// decoded defensively; the API is the authority.
import type { MessageKey } from '@/i18n/translate';

import type { ItemType } from './types';

/** Legacy `validation.json`. */
export const TITLE_MAX = 300;
export const ABSTRACT_MAX = 5000;

/** Reader groups the form offers (`self` is always kept: the editors read their view). */
export const READER_GROUPS = ['public', 'members', 'publishers', 'admins'] as const;
/** Editor groups (`self`: the view's last editor). */
export const EDITOR_GROUPS = ['self', 'publishers', 'admins'] as const;

/** What the General section edits. */
export interface GeneralDraft {
  title: Record<string, string>;
  abstract: Record<string, string>;
  projects: string[];
  readers: string[];
  editorGroups: string[];
  /** Users granted edit, ids as decimal strings. */
  editors: string[];
}

export interface EditMember {
  id: string;
  email: string;
}

export interface EditProject {
  id: string;
  title: Record<string, string>;
}

export interface EditForm {
  id: string;
  type: ItemType;
  versionId: string;
  projectId: string | null;
  /** The stored document, as read (the sections read their parts from it). */
  data: Record<string, unknown>;
  draft: GeneralDraft;
  /** Members of the view's project (publishers and admins only see them). */
  members: EditMember[];
  /** Projects the view may be shown in. */
  projects: EditProject[];
}

const TYPES: readonly ItemType[] = ['vt', 'rt', 'sm', 'cc'];

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const texts = (v: unknown): Record<string, string> =>
  isObject(v)
    ? Object.fromEntries(
        Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string'),
      )
    : {};
const only = (list: readonly string[], v: unknown): string[] =>
  list.filter((g) => strings(v).includes(g));

/** The editor's answer, or null when it is not one. */
export function decodeForm(body: unknown): EditForm | null {
  if (!isObject(body) || !isObject(body.view)) return null;
  const v = body.view;
  const type = TYPES.find((t) => t === v.type);
  if (typeof v.id !== 'string' || typeof v.versionId !== 'string' || !v.versionId || !type)
    return null;
  const data = isObject(v.data) ? v.data : {};
  return {
    id: v.id,
    type,
    versionId: v.versionId,
    projectId: typeof v.projectId === 'string' ? v.projectId : null,
    data,
    draft: {
      title: texts(data.title),
      abstract: texts(data.abstract),
      projects: strings(data.projects),
      readers: only(READER_GROUPS, v.readers),
      editorGroups: only(EDITOR_GROUPS, v.editorGroups),
      editors: strings(body.editors),
    },
    members: (Array.isArray(body.members) ? body.members : []).flatMap((m) =>
      isObject(m) && typeof m.id === 'string' && typeof m.email === 'string'
        ? [{ id: m.id, email: m.email }]
        : [],
    ),
    projects: (Array.isArray(body.projects) ? body.projects : []).flatMap((p) =>
      isObject(p) && typeof p.id === 'string' ? [{ id: p.id, title: texts(p.title) }] : [],
    ),
  };
}

const trimmed = (t: Record<string, string>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(t)
      .map(([k, v]) => [k, v.trim()] as const)
      .filter(([, v]) => v),
  );

/** Errors of a draft by field (`title.en`), as the API would refuse it. */
export function generalErrors(d: GeneralDraft): Record<string, MessageKey> {
  const out: Record<string, MessageKey> = {};
  if (!d.title.en?.trim()) out['title.en'] = 'app_view_edit_title_required';
  for (const [field, values, max] of [
    ['title', d.title, TITLE_MAX],
    ['abstract', d.abstract, ABSTRACT_MAX],
  ] as const)
    for (const [lang, text] of Object.entries(values))
      if ([...text.trim()].length > max) out[`${field}.${lang}`] = 'app_view_edit_too_long';
  return out;
}

/** The API body of the General section. */
export function generalBody(versionId: string, d: GeneralDraft): Record<string, unknown> {
  return {
    versionId,
    title: trimmed(d.title),
    abstract: trimmed(d.abstract),
    projects: d.projects,
    readers: ['self', ...READER_GROUPS.filter((g) => d.readers.includes(g))],
    editorGroups: EDITOR_GROUPS.filter((g) => d.editorGroups.includes(g)),
    editors: d.editors,
  };
}

export type SaveError = 'stale' | 'forbidden' | 'failed' | string;
export type SaveResult = { ok: true; versionId: string } | { ok: false; error: SaveError };

export interface ViewEditApi {
  load(project: string, view: string, signal: AbortSignal): Promise<EditForm | null>;
  save(project: string, view: string, body: Record<string, unknown>): Promise<SaveResult>;
}

const path = (project: string, view: string) =>
  `/api/projects/${encodeURIComponent(project)}/views/${encodeURIComponent(view)}`;

export function createViewEditApi(fetchFn: typeof fetch = (...a) => fetch(...a)): ViewEditApi {
  return {
    async load(project, view, signal) {
      try {
        const res = await fetchFn(`${path(project, view)}/edit`, {
          credentials: 'same-origin',
          signal,
        });
        return res.ok ? decodeForm(await res.json()) : null;
      } catch {
        return null;
      }
    },
    async save(project, view, body) {
      try {
        const res = await fetchFn(path(project, view), {
          method: 'PUT',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const answer: unknown = await res.json().catch(() => null);
        if (res.ok && isObject(answer) && typeof answer.versionId === 'string')
          return { ok: true, versionId: answer.versionId };
        if (res.status === 409) return { ok: false, error: 'stale' };
        if (res.status === 401 || res.status === 403) return { ok: false, error: 'forbidden' };
        if (res.status === 400 && isObject(answer) && typeof answer.error === 'string')
          return { ok: false, error: answer.error };
        return { ok: false, error: 'failed' };
      } catch {
        return { ok: false, error: 'failed' };
      }
    },
  };
}
