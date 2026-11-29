// SPDX-License-Identifier: GPL-3.0-or-later
// A project store on an in-memory API, for component tests.
import type { Project, ProjectsApi } from '@/projects/api';
import { DEFAULT_PROJECT_MAP } from '@/projects/map-settings';
import { createProjectStore, type ProjectStore } from '@/projects/store';

export const project = (id: string, over: Partial<Project> = {}): Project => ({
  id,
  title: { en: id },
  description: {},
  orgName: null,
  topics: [],
  featuredRank: null,
  archived: false,
  isDefault: false,
  isPublic: true,
  allowJoin: false,
  hasLogo: false,
  createdAt: null,
  modifiedAt: null,
  role: 'guest',
  isMember: false,
  isFavorite: false,
  viewCount: 0,
  memberCount: 0,
  map: DEFAULT_PROJECT_MAP,
  ...over,
});

/** A started store over `projects`; the first one is the default project. */
export async function projectStore(
  projects: Project[],
  href = 'http://app.test/',
): Promise<ProjectStore & { api: ProjectsApi }> {
  const byId = new Map(projects.map((p) => [p.id, p]));
  const api: ProjectsApi = {
    list: vi.fn(async () => [...byId.values()]),
    get: vi.fn(async (id: string) => byId.get(id) ?? null),
    defaultId: vi.fn(async () => projects[0]?.id ?? null),
    setFavorite: vi.fn(async () => true),
  };
  let loc = href;
  const store = createProjectStore({ api, url: () => loc, navigate: (next) => void (loc = next) });
  await store.start();
  return Object.assign(store, { api });
}
