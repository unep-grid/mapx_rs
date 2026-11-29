// SPDX-License-Identifier: GPL-3.0-or-later
import type { Project, ProjectsApi } from './api';
import { DEFAULT_PROJECT_MAP } from '@/projects/map-settings';
import { createProjectStore } from './store';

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

function fakeApi(visible: Record<string, Project>, defaultId: string | null = 'HOME') {
  const api: ProjectsApi & { favorites: string[] } = {
    favorites: [],
    list: vi.fn(async () => Object.values(visible)),
    get: vi.fn(async (id: string) => visible[id] ?? null),
    defaultId: vi.fn(async () => defaultId),
    setFavorite: vi.fn(async (id: string, on: boolean) => {
      api.favorites = on ? [...api.favorites, id] : api.favorites.filter((f) => f !== id);
      return true;
    }),
  };
  return api;
}

function fakeLocation(href: string) {
  const loc = { href, pushed: [] as string[] };
  return {
    loc,
    url: () => loc.href,
    navigate: (next: string) => {
      loc.href = next;
      loc.pushed.push(next);
    },
  };
}

describe('project store', () => {
  it('opens the project named in the URL', async () => {
    const api = fakeApi({ HOME: p('HOME'), A: p('A') });
    const { url, navigate } = fakeLocation('http://app.test/?project=A&language=fr');
    const s = createProjectStore({ api, url, navigate });
    expect(s.getSnapshot().status).toBe('loading');
    await s.start();
    expect(s.getSnapshot()).toMatchObject({ status: 'ready', current: { id: 'A' }, missing: null });
  });

  it('falls back to the default project, and says when the URL project is not visible', async () => {
    const api = fakeApi({ HOME: p('HOME') });
    const { url, navigate, loc } = fakeLocation('http://app.test/?project=SECRET');
    const s = createProjectStore({ api, url, navigate });
    await s.start();
    expect(s.getSnapshot()).toMatchObject({ current: { id: 'HOME' }, missing: 'SECRET' });
    expect(new URL(loc.href).searchParams.get('project')).toBe('HOME');
  });

  it('opens no project when there is neither a URL project nor a default', async () => {
    const s = createProjectStore({ api: fakeApi({}, null), ...fakeLocation('http://app.test/') });
    await s.start();
    expect(s.getSnapshot()).toMatchObject({ status: 'ready', current: null, missing: null });
  });

  it('switches project and writes it in the URL, keeping the other parameters', async () => {
    const api = fakeApi({ HOME: p('HOME'), B: p('B') });
    const { url, navigate, loc } = fakeLocation('http://app.test/?language=fr');
    const s = createProjectStore({ api, url, navigate });
    await s.start();
    expect(await s.switchTo('B')).toBe(true);
    expect(s.getSnapshot().current?.id).toBe('B');
    const params = new URL(loc.href).searchParams;
    expect([params.get('project'), params.get('language')]).toEqual(['B', 'fr']);
    expect(await s.switchTo('NOPE')).toBe(false);
    expect(s.getSnapshot().current?.id).toBe('B'); // unchanged
  });

  it('reloads the current project and the list after a session change', async () => {
    const visible: Record<string, Project> = { HOME: p('HOME'), A: p('A') };
    const api = fakeApi(visible);
    const s = createProjectStore({ api, ...fakeLocation('http://app.test/?project=A') });
    await s.start();
    await s.loadList();
    visible.A = p('A', { role: 'admin', isMember: true });
    await s.refresh();
    expect(s.getSnapshot().current?.role).toBe('admin');
    expect(s.getSnapshot().list?.find((x) => x.id === 'A')?.role).toBe('admin');
  });

  it('marks a favourite at once and keeps it when the API agrees', async () => {
    const api = fakeApi({ HOME: p('HOME'), A: p('A') });
    const s = createProjectStore({ api, ...fakeLocation('http://app.test/') });
    await s.start();
    await s.loadList();
    const pending = s.setFavorite('A', true);
    expect(s.getSnapshot().list?.find((x) => x.id === 'A')?.isFavorite).toBe(true);
    expect(await pending).toBe(true);
    expect(api.favorites).toEqual(['A']);
  });

  it('undoes a favourite the API refused', async () => {
    const api = fakeApi({ HOME: p('HOME'), A: p('A') });
    api.setFavorite = vi.fn(async () => false);
    const s = createProjectStore({ api, ...fakeLocation('http://app.test/') });
    await s.start();
    await s.loadList();
    expect(await s.setFavorite('A', true)).toBe(false);
    expect(s.getSnapshot().list?.find((x) => x.id === 'A')?.isFavorite).toBe(false);
  });

  it('reports a list that could not be loaded', async () => {
    const api = fakeApi({ HOME: p('HOME') });
    api.list = vi.fn(async () => Promise.reject(new Error('offline')));
    const s = createProjectStore({ api, ...fakeLocation('http://app.test/') });
    await s.loadList();
    expect(s.getSnapshot().listStatus).toBe('error');
  });
});

/** A promise to resolve by hand. */
function deferred<T>() {
  let resolve: (v: T) => void = () => {};
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function trackingLocation(href: string) {
  const loc = { href, log: [] as string[] };
  return {
    loc,
    url: () => loc.href,
    navigate: (next: string, mode: 'push' | 'replace') => {
      loc.href = next;
      loc.log.push(`${mode} ${new URL(next).searchParams.get('project')}`);
    },
  };
}

describe('project store: races, history and failures', () => {
  it('keeps the latest navigation when an earlier answer arrives last', async () => {
    const slow = deferred<Project | null>();
    const api = fakeApi({ HOME: p('HOME'), A: p('A'), B: p('B') });
    const s = createProjectStore({ api, ...fakeLocation('http://app.test/') });
    await s.start();
    api.get = vi.fn((id: string) => (id === 'A' ? slow.promise : Promise.resolve(p(id))));
    const first = s.switchTo('A');
    await s.switchTo('B');
    slow.resolve(p('A'));
    expect(await first).toBe(false);
    expect(s.getSnapshot().current?.id).toBe('B');
  });

  it('corrects the URL in place, and adds a history entry only for a chosen switch', async () => {
    const api = fakeApi({ HOME: p('HOME'), B: p('B') });
    const { loc, ...location } = trackingLocation('http://app.test/?project=SECRET');
    const s = createProjectStore({ api, ...location });
    await s.start();
    await s.switchTo('B');
    expect(loc.log).toEqual(['replace HOME', 'push B']);
  });

  it('keeps the URL and reports an error when the API fails (only a 404 falls back)', async () => {
    const api = fakeApi({ HOME: p('HOME') });
    api.get = vi.fn(async () => Promise.reject(new Error('HTTP 500')));
    const { loc, ...location } = trackingLocation('http://app.test/?project=A');
    const s = createProjectStore({ api, ...location });
    await s.start();
    expect(s.getSnapshot()).toMatchObject({ status: 'error', current: null, missing: null });
    expect(loc.log).toEqual([]);
    expect(new URL(loc.href).searchParams.get('project')).toBe('A');
  });

  it("drops the previous user's projects at once on a session change, and their late list", async () => {
    const lateList = deferred<Project[]>();
    const api = fakeApi({ HOME: p('HOME'), PRIV: p('PRIV', { role: 'admin', isMember: true }) });
    const s = createProjectStore({ api, ...fakeLocation('http://app.test/?project=PRIV') });
    await s.start();
    await s.loadList();
    api.list = vi.fn(() => lateList.promise);
    const reloading = s.loadList();
    api.get = vi.fn(async (id: string) => (id === 'HOME' ? p('HOME') : null));
    api.list = vi.fn(async () => [p('HOME')]);
    const refreshing = s.refresh();
    expect(s.getSnapshot()).toMatchObject({ status: 'loading', current: null, list: null });
    await refreshing;
    lateList.resolve([p('HOME'), p('PRIV', { role: 'admin' })]);
    await reloading;
    expect(s.getSnapshot().current?.id).toBe('HOME');
    expect(s.getSnapshot().list?.map((x) => x.id)).toEqual(['HOME']);
  });

  it('ignores favourite clicks while one is pending for that project', async () => {
    const answer = deferred<boolean>();
    const api = fakeApi({ HOME: p('HOME'), A: p('A') });
    api.setFavorite = vi.fn(() => answer.promise);
    const s = createProjectStore({ api, ...fakeLocation('http://app.test/') });
    await s.start();
    await s.loadList();
    const first = s.setFavorite('A', true);
    expect(s.getSnapshot().pendingFavorites.has('A')).toBe(true);
    expect(await s.setFavorite('A', false)).toBe(false);
    answer.resolve(true);
    expect(await first).toBe(true);
    expect(api.setFavorite).toHaveBeenCalledTimes(1);
    expect(s.getSnapshot().pendingFavorites.has('A')).toBe(false);
    expect(s.getSnapshot().list?.find((x) => x.id === 'A')?.isFavorite).toBe(true);
  });

  it('reloads one edited project where it is shown, without navigating', async () => {
    const visible = { HOME: p('HOME'), A: p('A') };
    const api = fakeApi(visible);
    const where = fakeLocation('http://app.test/?project=A');
    const s = createProjectStore({ api, ...where });
    await s.start();
    await s.loadList();
    visible.A = p('A', { title: { en: 'Renamed' }, isPublic: false });
    await s.reloadProject('A');
    expect(s.getSnapshot().current).toMatchObject({
      id: 'A',
      title: { en: 'Renamed' },
      isPublic: false,
    });
    expect(s.getSnapshot().list?.find((x) => x.id === 'A')?.title).toEqual({ en: 'Renamed' });
    expect(where.loc.pushed).toEqual([]);
    // Another project open meanwhile: left as is.
    await s.switchTo('HOME');
    await s.reloadProject('A');
    expect(s.getSnapshot().current?.id).toBe('HOME');
  });
});
