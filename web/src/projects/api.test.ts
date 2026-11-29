// SPDX-License-Identifier: GPL-3.0-or-later
import { decodeProject, decodeProjects } from './api';
import { DEFAULT_PROJECT_MAP } from './map-settings';

const RAW = {
  id: 'MX-A3M',
  title: { en: 'UN Environment Afghanistan', fr: 'ONU Environnement Afghanistan', de: '' },
  description: { en: 'Data' },
  orgName: 'UNEP',
  topics: ['oceans', 3, 'biota'],
  featuredRank: 6000,
  archived: false,
  isDefault: false,
  isPublic: true,
  allowJoin: false,
  hasLogo: true,
  createdAt: '2020-01-02T10:00:00+00:00',
  modifiedAt: null,
  role: 'publisher',
  isMember: true,
  isFavorite: true,
  viewCount: 209,
  memberCount: 51,
};

describe('decodeProject', () => {
  it('keeps the shape the browser reads, dropping bad entries', () => {
    expect(decodeProject(RAW)).toEqual({
      ...RAW,
      title: { en: 'UN Environment Afghanistan', fr: 'ONU Environnement Afghanistan' },
      topics: ['oceans', 'biota'],
      map: DEFAULT_PROJECT_MAP,
    });
  });

  it('refuses rows without an id or with an unknown role', () => {
    expect(decodeProject({ ...RAW, id: '' })).toBeNull();
    expect(decodeProject({ ...RAW, role: 'boss' })).toBeNull();
    expect(decodeProject('x')).toBeNull();
  });

  it('defaults what is missing or of another type', () => {
    const p = decodeProject({ id: 'X', role: 'guest' });
    expect(p).toMatchObject({
      title: {},
      description: {},
      orgName: null,
      topics: [],
      featuredRank: null,
      archived: false,
      viewCount: 0,
      isFavorite: false,
    });
  });
});

describe('decodeProjects', () => {
  it('reads {projects: [...]}, dropping bad rows and repeated ids', () => {
    expect(
      decodeProjects({
        projects: [RAW, { id: 'MX-A3M', role: 'guest' }, null, { ...RAW, id: 'B' }],
      }).map((p) => p.id),
    ).toEqual(['MX-A3M', 'B']);
    expect(decodeProjects({})).toEqual([]);
  });
});
