// SPDX-License-Identifier: GPL-3.0-or-later
// Projects from the API (docs/projects.md): decoded defensively at the
// boundary, like the views. Titles and descriptions stay i18n objects; the
// interface picks the language.
import { decodeI18n, decodeStrings } from '@/views/decode';

import { decodeProjectMap, type ProjectMap } from './map-settings';
import type { I18nText } from '@/views/types';

export const PROJECT_ROLES = ['guest', 'member', 'publisher', 'admin'] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

export interface Project {
  id: string;
  title: I18nText;
  description: I18nText;
  orgName: string | null;
  /** Legacy project themes (ISO topic categories). */
  topics: string[];
  featuredRank: number | null;
  archived: boolean;
  /** The configured default project: never archived. */
  isDefault: boolean;
  isPublic: boolean;
  allowJoin: boolean;
  hasLogo: boolean;
  createdAt: string | null;
  modifiedAt: string | null;
  role: ProjectRole;
  /** A membership row exists (root is admin everywhere without one). */
  isMember: boolean;
  isFavorite: boolean;
  viewCount: number;
  memberCount: number;
  /** Applied to the map when the project opens. */
  map: ProjectMap;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const int = (v: unknown): number | null =>
  typeof v === 'number' && Number.isInteger(v) ? v : null;
const isRole = (v: unknown): v is ProjectRole => PROJECT_ROLES.some((r) => r === v);

/** A project row, or null when it has no id or an unknown role. */
export function decodeProject(raw: unknown): Project | null {
  if (!isObject(raw)) return null;
  const id = str(raw.id);
  if (!id || !isRole(raw.role)) return null;
  return {
    id,
    title: decodeI18n(raw.title),
    description: decodeI18n(raw.description),
    orgName: str(raw.orgName),
    topics: decodeStrings(raw.topics),
    featuredRank: int(raw.featuredRank),
    archived: raw.archived === true,
    isDefault: raw.isDefault === true,
    isPublic: raw.isPublic === true,
    allowJoin: raw.allowJoin === true,
    hasLogo: raw.hasLogo === true,
    createdAt: str(raw.createdAt),
    modifiedAt: str(raw.modifiedAt),
    role: raw.role,
    isMember: raw.isMember === true,
    isFavorite: raw.isFavorite === true,
    viewCount: int(raw.viewCount) ?? 0,
    memberCount: int(raw.memberCount) ?? 0,
    map: decodeProjectMap(raw),
  };
}

/** `{projects: [...]}`: bad rows and repeated ids dropped. */
export function decodeProjects(raw: unknown): Project[] {
  const rows = isObject(raw) && Array.isArray(raw.projects) ? raw.projects : [];
  const seen = new Set<string>();
  const out: Project[] = [];
  for (const row of rows) {
    const p = decodeProject(row);
    if (p && !seen.has(p.id)) {
      seen.add(p.id);
      out.push(p);
    }
  }
  return out;
}

export interface ProjectsApi {
  list(): Promise<Project[]>;
  /** One project, or null when the caller may not see it. */
  get(id: string): Promise<Project | null>;
  /** The configured default project, or null. */
  defaultId(): Promise<string | null>;
  setFavorite(id: string, favorite: boolean): Promise<boolean>;
}

/** The API on the app origin (/api/projects, docs/auth.md "Origin"). */
export function createProjectsApi(fetchFn: typeof fetch = (...a) => fetch(...a)): ProjectsApi {
  const call = (path: string, init: RequestInit = {}) =>
    fetchFn(`/api/projects${path}`, { ...init, credentials: 'same-origin' });
  const json = async (res: Response): Promise<unknown> =>
    res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`));
  return {
    list: async () => decodeProjects(await json(await call(''))),
    async get(id) {
      const res = await call(`/${encodeURIComponent(id)}`);
      if (res.status === 404) return null;
      return decodeProject(await json(res));
    },
    async defaultId() {
      const body = await json(await call('/default'));
      return isObject(body) ? str(body.id) : null;
    },
    async setFavorite(id, favorite) {
      const res = await call(`/${encodeURIComponent(id)}/favorite`, {
        method: favorite ? 'PUT' : 'DELETE',
      });
      return res.ok;
    },
  };
}
