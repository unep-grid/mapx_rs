// SPDX-License-Identifier: GPL-3.0-or-later
import type { Project } from './api';
import { DEFAULT_PROJECT_MAP } from './map-settings';
import { DEFAULT_BROWSER_STATE, indexProjects, selectProjects } from './select';

const p = (id: string, over: Partial<Project> = {}): Project => ({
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

const ALL = [
  p('Zeta'),
  p('Alpha', { archived: true }),
  p('Beta', { featuredRank: 2000 }),
  p('Gamma', { featuredRank: 1000 }),
  p('Delta', { isFavorite: true }),
  p('Epsilon', { isFavorite: true, featuredRank: 500 }),
  p('Kappa', {
    role: 'publisher',
    isMember: true,
    topics: ['oceans'],
    viewCount: 9,
    memberCount: 2,
    createdAt: '2021-01-01T00:00:00Z',
  }),
  p('Lambda', {
    role: 'admin',
    isMember: true,
    topics: ['oceans', 'biota'],
    viewCount: 3,
    memberCount: 7,
    createdAt: '2020-01-01T00:00:00Z',
    description: { en: 'Coral reefs' },
    orgName: 'GRID-Arendal',
  }),
];
const ids = (list: { project: Project }[]) => list.map((e) => e.project.id);
const select = (over: Partial<typeof DEFAULT_BROWSER_STATE> = {}) =>
  ids(selectProjects(indexProjects(ALL, 'en'), { ...DEFAULT_BROWSER_STATE, ...over }, 'en'));

describe('selectProjects', () => {
  it('orders by default: favourites, featured by rank, the rest by title, archived last', () => {
    expect(select()).toEqual([
      'Delta',
      'Epsilon',
      'Gamma',
      'Beta',
      'Kappa',
      'Lambda',
      'Zeta',
      'Alpha',
    ]);
  });

  it('searches title, description, organisation and id, without case or accents', () => {
    expect(select({ search: 'CORAL' })).toEqual(['Lambda']);
    expect(select({ search: 'arendal' })).toEqual(['Lambda']);
    expect(select({ search: 'kap' })).toEqual(['Kappa']);
  });

  it('keeps my projects (memberships), a role, and every picked theme', () => {
    expect(select({ scope: 'mine' })).toEqual(['Kappa', 'Lambda']);
    expect(select({ role: 'admin' })).toEqual(['Lambda']);
    expect(select({ topics: ['oceans', 'biota'] })).toEqual(['Lambda']);
    expect(select({ topics: ['oceans'] })).toEqual(['Kappa', 'Lambda']);
  });

  it('sorts by name, creation date, views and members', () => {
    expect(select({ scope: 'mine', sort: 'name_desc' })).toEqual(['Lambda', 'Kappa']);
    expect(select({ scope: 'mine', sort: 'created_asc' })).toEqual(['Lambda', 'Kappa']);
    expect(select({ scope: 'mine', sort: 'views_desc' })).toEqual(['Kappa', 'Lambda']);
    expect(select({ scope: 'mine', sort: 'members_desc' })).toEqual(['Lambda', 'Kappa']);
  });

  it('reads titles in the interface language', () => {
    const fr = indexProjects([p('X', { title: { en: 'Oceans', fr: 'Océans' } })], 'fr');
    expect(fr[0]?.title).toBe('Océans');
    expect(fr[0]?.titleLang).toBe('fr');
  });
});
