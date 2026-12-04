// SPDX-License-Identifier: GPL-3.0-or-later
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { type Session, SessionContext, type SessionState } from '@/auth/session';
import { axeViolations } from '@/test/axe';
import { project, projectStore } from '@/test/projects';

import { ProjectBrowser } from './ProjectBrowser';
import { ProjectsContext } from './store';

function session(state: SessionState): Session {
  return {
    subscribe: () => () => {},
    getSnapshot: () => state,
    refresh: async () => {},
    requestCode: async () => ({ ok: true }),
    signIn: async () => ({ ok: true }),
    signOut: async () => ({ ok: true }),
  };
}

const PROJECTS = [
  project('HOME', { title: { en: 'World' }, isDefault: true }),
  project('AFG', {
    title: { en: 'UN Environment Afghanistan' },
    description: { en: 'Geology and land cover' },
    orgName: 'UNEP',
    topics: ['oceans'],
    featuredRank: 1000,
    role: 'admin',
    isMember: true,
    viewCount: 209,
    memberCount: 51,
  }),
  project('OLD', { title: { en: 'Old project' }, archived: true }),
  project('FAV', { title: { en: 'Fred demo' }, isFavorite: true }),
];

async function setup(
  state: SessionState = { status: 'signed_in', user: { id: 1, email: 'a@x.org', language: 'en' } },
) {
  const store = await projectStore(PROJECTS);
  const utils = render(
    <SessionContext value={session(state)}>
      <ProjectsContext value={store}>
        <ProjectBrowser>
          <button type="button">Projects</button>
        </ProjectBrowser>
      </ProjectsContext>
    </SessionContext>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Projects' }));
  const dialog = await screen.findByRole('dialog', { name: 'List of projects' });
  await within(dialog).findByRole('list', { name: 'List of projects' });
  return { store, dialog, ...utils };
}

const rows = (dialog: HTMLElement) => within(dialog).getAllByRole('listitem');
const titles = (dialog: HTMLElement) =>
  rows(dialog).map((r) => r.querySelector('[data-slot="project-title"]')?.textContent);

describe('ProjectBrowser', () => {
  it('gives creators a menu per project: archive, restore, delete an archived one', async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ archived: true })));
    vi.stubGlobal('fetch', fetchFn);
    const { dialog } = await setup({
      status: 'signed_in',
      user: { id: 1, email: 'a@x.org', language: 'en', isProjectCreator: true },
    } as SessionState);
    const menuOf = async (title: string) => {
      fireEvent.pointerDown(
        within(dialog).getByRole('button', { name: `Project actions: ${title}` }),
        { button: 0, ctrlKey: false },
      );
      return screen.findByRole('menu', { name: `Project actions: ${title}` });
    };
    let menu = await menuOf('Old project');
    expect(within(menu).getByRole('menuitem', { name: 'Unarchive project' })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: 'Delete project' })).toBeInTheDocument();
    // Root only features.
    expect(within(menu).queryByRole('menuitem', { name: /Feature/ })).toBeNull();
    fireEvent.keyDown(menu, { key: 'Escape' });
    // A featured project is never archived: said in the item.
    menu = await menuOf('UN Environment Afghanistan');
    const archive = within(menu).getByRole('menuitem', { name: /Archive project/ });
    expect(archive).toHaveAttribute('aria-disabled', 'true');
    // Reached by the arrows (not data-disabled), its reason read as its description.
    expect(archive).not.toHaveAttribute('data-disabled');
    expect(archive).toHaveAccessibleName('Archive project');
    expect(archive).toHaveAccessibleDescription(
      'Remove this project from Featured before archiving it',
    );
    fireEvent.keyDown(menu, { key: 'Escape' });
    // The default project is never archived.
    menu = await menuOf('World');
    expect(
      within(menu).getByRole('menuitem', { name: 'Archive project' }),
    ).toHaveAccessibleDescription('The default project cannot be archived.');
    fireEvent.keyDown(menu, { key: 'Escape' });
    menu = await menuOf('Fred demo');
    expect(within(menu).queryByRole('menuitem', { name: 'Delete project' })).toBeNull();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Archive project' }));
    await waitFor(() =>
      expect(fetchFn).toHaveBeenCalledWith(
        '/api/projects/FAV/archived',
        expect.objectContaining({ method: 'PUT', body: '{"archived":true}' }),
      ),
    );
    vi.unstubAllGlobals();
  });

  it('gives root the featured actions too', async () => {
    const { dialog } = await setup({
      status: 'signed_in',
      user: { id: 1, email: 'a@x.org', language: 'en', isProjectCreator: true, isRoot: true },
    } as SessionState);
    fireEvent.pointerDown(
      within(dialog).getByRole('button', { name: 'Project actions: UN Environment Afghanistan' }),
      { button: 0, ctrlKey: false },
    );
    const menu = await screen.findByRole('menu');
    expect(
      within(menu).getByRole('menuitem', { name: 'Remove from featured' }),
    ).toBeInTheDocument();
    fireEvent.keyDown(menu, { key: 'Escape' });
    fireEvent.pointerDown(
      within(dialog).getByRole('button', { name: 'Project actions: Old project' }),
      { button: 0, ctrlKey: false },
    );
    const old = await screen.findByRole('menu', { name: 'Project actions: Old project' });
    expect(within(old).getByRole('menuitem', { name: /Feature project/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('offers no project actions to the others', async () => {
    const { dialog } = await setup();
    expect(
      within(dialog).queryByRole('button', { name: /Project actions/ }),
    ).not.toBeInTheDocument();
  });

  it('lists the projects in the default order with their marks', async () => {
    const { dialog } = await setup();
    expect(titles(dialog)).toEqual([
      'Fred demo',
      'UN Environment Afghanistan',
      'World',
      'Old project',
    ]);
    const afg = rows(dialog)[1] as HTMLElement;
    expect(within(afg).getByText('Geology and land cover')).toBeInTheDocument();
    expect(within(afg).getByLabelText('Featured')).toBeInTheDocument();
    expect(within(afg).getByLabelText('Role: Administrator')).toBeInTheDocument();
    expect(within(afg).getByLabelText('Views: 209')).toBeInTheDocument();
    expect(within(afg).getByLabelText('Collaborators: 51')).toBeInTheDocument();
    expect(
      within(rows(dialog)[3] as HTMLElement).getByLabelText('Archived project'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Projects shown: 4 of 4')).toBeInTheDocument();
  });

  it('marks the open project and opens another one', async () => {
    const { dialog, store } = await setup();
    expect(within(dialog).getByRole('button', { name: /^World/ })).toHaveAttribute(
      'aria-current',
      'true',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: /^UN Environment Afghanistan/ }));
    await waitFor(() => expect(store.getSnapshot().current?.id).toBe('AFG'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('searches and filters, then resets', async () => {
    const { dialog } = await setup();
    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Search projects' }), {
      target: { value: 'geology' },
    });
    expect(titles(dialog)).toEqual(['UN Environment Afghanistan']);
    expect(within(dialog).getByText('Projects shown: 1 of 4')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /^Search tools/ }));
    const tools = await screen.findByRole('dialog', { name: 'Search tools' });
    fireEvent.click(within(tools).getByRole('radio', { name: 'My projects' }));
    expect(titles(dialog)).toEqual(['UN Environment Afghanistan']);
    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Search projects' }), {
      target: { value: 'zzz' },
    });
    expect(within(dialog).getByRole('button', { name: /^Search tools/ })).toHaveAttribute(
      'data-active',
      'true',
    );
    fireEvent.click(within(tools).getByRole('button', { name: 'Reset all' }));
    // Search and tools alike.
    expect(within(dialog).getByRole('searchbox', { name: 'Search projects' })).toHaveValue('');
    expect(titles(dialog)).toHaveLength(4);
  });

  it('finds a project by the name of its theme, in the interface language', async () => {
    const { dialog } = await setup();
    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Search projects' }), {
      target: { value: 'oceans' },
    });
    expect(titles(dialog)).toEqual(['UN Environment Afghanistan']);
  });

  it('says when nothing matches', async () => {
    const { dialog } = await setup();
    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Search projects' }), {
      target: { value: 'zzz' },
    });
    expect(within(dialog).getByText('No project matches these filters.')).toBeInTheDocument();
  });

  it('toggles a favourite for signed-in users only', async () => {
    const { dialog, store } = await setup();
    const star = within(dialog).getByRole('button', { name: 'Add to favorites: World' });
    expect(star).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(star);
    await waitFor(() => expect(store.api.setFavorite).toHaveBeenCalledWith('HOME', true));
    expect(titles(dialog)[0]).toBe('Fred demo');
  });

  it('notifies with error level when toggling a favourite fails', async () => {
    const { notificationCenter } = await import('@/notifications');
    notificationCenter.setScope('1', null);
    await notificationCenter.clear();
    const { dialog, store } = await setup();
    vi.mocked(store.api.setFavorite).mockResolvedValueOnce(false);
    const star = within(dialog).getByRole('button', { name: 'Add to favorites: World' });
    fireEvent.click(star);
    await waitFor(() =>
      expect(
        notificationCenter
          .getSnapshot()
          .notes.some((n) => n.level === 'error' && /favorite/i.test(n.title)),
      ).toBe(true),
    );
  });

  it('hides favourites when signed out', async () => {
    const { dialog } = await setup({ status: 'signed_out' });
    expect(within(dialog).queryByRole('button', { name: /favorites/ })).toBeNull();
  });

  it('has no axe violations', async () => {
    const { dialog } = await setup();
    expect(await axeViolations(dialog)).toEqual([]);
  });
});
