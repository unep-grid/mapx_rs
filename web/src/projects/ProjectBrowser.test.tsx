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
  project('HOME', { title: { en: 'World' } }),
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

async function setup(state: SessionState = { status: 'signed_in', user: { id: 1, email: 'a@x.org', language: 'en' } }) {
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
const titles = (dialog: HTMLElement) => rows(dialog).map((r) => r.querySelector('[data-slot="project-title"]')?.textContent);

describe('ProjectBrowser', () => {
  it('offers deletion of archived projects to creators only', async () => {
    const { dialog } = await setup({ status: 'signed_in', user: { id: 1, email: 'a@x.org', language: 'en', isProjectCreator: true } } as SessionState);
    expect(within(dialog).getByRole('button', { name: 'Delete project: Old project' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Delete project: Fred demo' })).not.toBeInTheDocument();
  });

  it('offers no deletion to the others', async () => {
    const { dialog } = await setup();
    expect(within(dialog).queryByRole('button', { name: /Delete project/ })).not.toBeInTheDocument();
  });

  it('lists the projects in the default order with their marks', async () => {
    const { dialog } = await setup();
    expect(titles(dialog)).toEqual(['Fred demo', 'UN Environment Afghanistan', 'World', 'Old project']);
    const afg = rows(dialog)[1] as HTMLElement;
    expect(within(afg).getByText('Geology and land cover')).toBeInTheDocument();
    expect(within(afg).getByLabelText('Featured')).toBeInTheDocument();
    expect(within(afg).getByLabelText('Role: Administrator')).toBeInTheDocument();
    expect(within(afg).getByLabelText('Views: 209')).toBeInTheDocument();
    expect(within(afg).getByLabelText('Collaborators: 51')).toBeInTheDocument();
    expect(within(rows(dialog)[3] as HTMLElement).getByLabelText('Archived project')).toBeInTheDocument();
    expect(within(dialog).getByText('Projects shown: 4 of 4')).toBeInTheDocument();
  });

  it('marks the open project and opens another one', async () => {
    const { dialog, store } = await setup();
    expect(within(dialog).getByRole('button', { name: /^World/ })).toHaveAttribute('aria-current', 'true');
    fireEvent.click(within(dialog).getByRole('button', { name: /^UN Environment Afghanistan/ }));
    await waitFor(() => expect(store.getSnapshot().current?.id).toBe('AFG'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('searches and filters, then resets', async () => {
    const { dialog } = await setup();
    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Search projects' }), { target: { value: 'geology' } });
    expect(titles(dialog)).toEqual(['UN Environment Afghanistan']);
    expect(within(dialog).getByText('Projects shown: 1 of 4')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: /^Search tools/ }));
    const tools = await screen.findByRole('dialog', { name: 'Search tools' });
    fireEvent.click(within(tools).getByRole('radio', { name: 'My projects' }));
    expect(titles(dialog)).toEqual(['UN Environment Afghanistan']);
    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Search projects' }), { target: { value: 'zzz' } });
    expect(within(dialog).getByRole('button', { name: /^Search tools/ })).toHaveAttribute('data-active', 'true');
    fireEvent.click(within(tools).getByRole('button', { name: 'Reset all' }));
    // Search and tools alike.
    expect(within(dialog).getByRole('searchbox', { name: 'Search projects' })).toHaveValue('');
    expect(titles(dialog)).toHaveLength(4);
  });

  it('finds a project by the name of its theme, in the interface language', async () => {
    const { dialog } = await setup();
    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Search projects' }), { target: { value: 'oceans' } });
    expect(titles(dialog)).toEqual(['UN Environment Afghanistan']);
  });

  it('says when nothing matches', async () => {
    const { dialog } = await setup();
    fireEvent.change(within(dialog).getByRole('searchbox', { name: 'Search projects' }), { target: { value: 'zzz' } });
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

  it('hides favourites when signed out', async () => {
    const { dialog } = await setup({ status: 'signed_out' });
    expect(within(dialog).queryByRole('button', { name: /favorites/ })).toBeNull();
  });

  it('has no axe violations', async () => {
    const { dialog } = await setup();
    expect(await axeViolations(dialog)).toEqual([]);
  });
});
