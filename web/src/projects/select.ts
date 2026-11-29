// SPDX-License-Identifier: GPL-3.0-or-later
// What the project browser shows (docs/projects.md): search, scope, role,
// themes and sort, as legacy MapX; the default order puts favourites first,
// then featured projects by rank, the others by title, archived ones last.
import type { Language } from '@/i18n/languages';
import { foldText, resolveText } from '@/views/model';

import type { Project, ProjectRole } from './api';

export const PROJECT_SORTS = [
  'default',
  'name_asc',
  'name_desc',
  'created_desc',
  'created_asc',
  'views_desc',
  'views_asc',
  'members_desc',
  'members_asc',
] as const;
export type ProjectSort = (typeof PROJECT_SORTS)[number];

export interface BrowserState {
  search: string;
  /** All accessible projects, or the caller's memberships. */
  scope: 'all' | 'mine';
  role: ProjectRole | 'any';
  /** Every picked theme must be on the project. */
  topics: readonly string[];
  sort: ProjectSort;
}

export const DEFAULT_BROWSER_STATE: BrowserState = {
  search: '',
  scope: 'all',
  role: 'any',
  topics: [],
  sort: 'default',
};

export interface ProjectEntry {
  project: Project;
  title: string;
  titleLang: string | null;
  description: string;
  /** Folded title, description, organisation, id and theme names: searched. */
  folded: string;
}

/**
 * Resolved, searchable entries for a language (memoise per language).
 * `themeLabel` gives the displayed theme names, searched too (as legacy).
 */
export function indexProjects(
  projects: readonly Project[],
  lang: Language,
  themeLabel: (topic: string) => string = (t) => t,
): ProjectEntry[] {
  return projects.map((project) => {
    const { text: title, lang: titleLang } = resolveText(project.title, lang);
    const { text: description } = resolveText(project.description, lang);
    return {
      project,
      title: title || project.id,
      titleLang,
      description,
      folded: foldText(
        [
          title,
          description,
          project.orgName ?? '',
          project.id,
          ...project.topics.map(themeLabel),
        ].join(' '),
      ),
    };
  });
}

const time = (iso: string | null) => (iso ? Date.parse(iso) || 0 : 0);

export function selectProjects(
  entries: readonly ProjectEntry[],
  state: BrowserState,
  lang: Language,
): ProjectEntry[] {
  const words = foldText(state.search).split(/\s+/).filter(Boolean);
  const collator = new Intl.Collator(lang, { sensitivity: 'base', numeric: true });
  const byTitle = (a: ProjectEntry, b: ProjectEntry) => collator.compare(a.title, b.title);
  const kept = entries.filter(({ project: p, folded }) => {
    if (state.scope === 'mine' && !p.isMember) return false;
    if (state.role !== 'any' && p.role !== state.role) return false;
    if (!state.topics.every((t) => p.topics.includes(t))) return false;
    return words.every((w) => folded.includes(w));
  });
  const order: Record<ProjectSort, (a: ProjectEntry, b: ProjectEntry) => number> = {
    default: (a, b) => {
      const [p, q] = [a.project, b.project];
      if (p.isFavorite !== q.isFavorite) return p.isFavorite ? -1 : 1;
      if (p.isFavorite) return byTitle(a, b);
      if ((p.featuredRank !== null) !== (q.featuredRank !== null))
        return p.featuredRank !== null ? -1 : 1;
      if (p.featuredRank !== null && q.featuredRank !== null)
        return p.featuredRank - q.featuredRank || byTitle(a, b);
      if (p.archived !== q.archived) return p.archived ? 1 : -1;
      return byTitle(a, b);
    },
    name_asc: byTitle,
    name_desc: (a, b) => byTitle(b, a),
    created_desc: (a, b) => time(b.project.createdAt) - time(a.project.createdAt) || byTitle(a, b),
    created_asc: (a, b) => time(a.project.createdAt) - time(b.project.createdAt) || byTitle(a, b),
    views_desc: (a, b) => b.project.viewCount - a.project.viewCount || byTitle(a, b),
    views_asc: (a, b) => a.project.viewCount - b.project.viewCount || byTitle(a, b),
    members_desc: (a, b) => b.project.memberCount - a.project.memberCount || byTitle(a, b),
    members_asc: (a, b) => a.project.memberCount - b.project.memberCount || byTitle(a, b),
  };
  return kept.sort(order[state.sort]);
}

/** Whether the state narrows the list (Reset all is offered). */
export const isFiltered = (s: BrowserState) =>
  s.search.trim() !== '' ||
  s.scope !== 'all' ||
  s.role !== 'any' ||
  s.topics.length > 0 ||
  s.sort !== 'default';
