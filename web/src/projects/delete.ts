// SPDX-License-Identifier: GPL-3.0-or-later
// Project deletion (docs/projects.md, "Deletion"): the analysis of what
// goes, then the deletion confirmed by the English title typed again.
import { decodeI18n } from '@/views/decode';
import type { I18nText } from '@/views/types';

export interface DeletionAnalysis {
  projectId: string;
  title: I18nText;
  views: string[];
  sources: { id: string; title: I18nText }[];
  themes: string[];
  /** Views and join sources of other projects using a source of this one: they block the deletion. */
  usedElsewhere: { id: string; kind: 'view' | 'join'; projectId: string; sourceId: string }[];
}

export type Answer<T> = { ok: true; value: T } | { ok: false; error: string };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObject) : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export function decodeAnalysis(raw: unknown): DeletionAnalysis | null {
  if (!isObject(raw) || typeof raw.projectId !== 'string') return null;
  return {
    projectId: raw.projectId,
    title: decodeI18n(raw.title),
    views: list(raw.views).map((v) => str(v.id)),
    sources: list(raw.sources).map((s) => ({ id: str(s.id), title: decodeI18n(s.title) })),
    themes: list(raw.themes).map((t) => str(t.id)),
    usedElsewhere: list(raw.usedElsewhere).map((u) => ({
      id: str(u.viewId) || str(u.joinId),
      kind: typeof u.viewId === 'string' ? 'view' : 'join',
      projectId: str(u.projectId),
      sourceId: str(u.sourceId),
    })),
  };
}

export interface DeletionApi {
  analyse(project: string): Promise<Answer<DeletionAnalysis>>;
  remove(project: string, confirm: string): Promise<Answer<null>>;
}

export function createDeletionApi(fetchFn: typeof fetch = (...a) => fetch(...a)): DeletionApi {
  const errorOf = (body: unknown) => (isObject(body) && typeof body.error === 'string' ? body.error : 'failed');
  const base = (project: string) => `/api/projects/${encodeURIComponent(project)}`;
  return {
    async analyse(project) {
      try {
        const res = await fetchFn(`${base(project)}/deletion`, { credentials: 'same-origin' });
        const body: unknown = await res.json().catch(() => null);
        const analysis = res.ok ? decodeAnalysis(body) : null;
        return analysis ? { ok: true, value: analysis } : { ok: false, error: errorOf(body) };
      } catch {
        return { ok: false, error: 'failed' };
      }
    },
    async remove(project, confirm) {
      try {
        const res = await fetchFn(base(project), {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ confirm }),
        });
        if (res.status === 204) return { ok: true, value: null };
        return { ok: false, error: errorOf(await res.json().catch(() => null)) };
      } catch {
        return { ok: false, error: 'failed' };
      }
    },
  };
}

/** Message key of a refusal. */
export function deletionErrorKey(code: string): string {
  switch (code) {
    case 'confirm_mismatch':
      return 'app_delete_confirm_mismatch';
    case 'in_use':
      return 'app_delete_in_use';
    case 'not_archived':
      return 'app_delete_not_archived';
    case 'default_project':
      return 'app_delete_default';
    case 'forbidden':
      return 'project_manage_creation_not_allowed';
    default:
      return 'project_delete_error';
  }
}
