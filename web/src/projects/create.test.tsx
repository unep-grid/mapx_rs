// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { type Session, SessionContext, type SessionState } from '@/auth/session';
import { ToolboxTab } from '@/shell/ToolboxTab';
import { project, projectStore } from '@/test/projects';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { createErrorKey, createProject } from './create';
import { CreateProjectDialog } from './CreateProjectDialog';
import { ProjectsContext } from './store';

describe('createProject', () => {
  it('posts the name and reads the new project or the refusal', async () => {
    const created = vi.fn(async () =>
      Response.json({ id: 'MX-NEW', role: 'admin', title: { en: 'Reefs' } }, { status: 201 }),
    );
    await expect(createProject('Reefs', created)).resolves.toMatchObject({
      ok: true,
      project: { id: 'MX-NEW', role: 'admin' },
    });
    expect(created).toHaveBeenCalledWith(
      '/api/projects',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ name: 'Reefs' }) }),
    );
    const taken = vi.fn(async () => Response.json({ error: 'name_taken' }, { status: 409 }));
    await expect(createProject('Reefs', taken)).resolves.toEqual({
      ok: false,
      error: 'name_taken',
    });
    expect(createErrorKey('name_taken')).toBe('project_manage_name_not_available');
    expect(createErrorKey('name_length')).toBe('project_manage_name_not_in_range');
  });
});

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

const user = (isProjectCreator: boolean) =>
  ({
    status: 'signed_in',
    user: { id: 1, email: 'a@x.org', language: 'en', isProjectCreator },
  }) as SessionState;

describe('Add a new project', () => {
  async function toolbox(creator: boolean) {
    const store = await projectStore([
      project('HOME'),
      project('MX-NEW', { role: 'admin', title: { en: 'Reefs' } }),
    ]);
    render(
      <ThemeProvider>
        <SessionContext value={session(user(creator))}>
          <ProjectsContext value={store}>
            <ToolboxTab onResetLayout={() => {}} />
          </ProjectsContext>
        </SessionContext>
      </ThemeProvider>,
    );
    return store;
  }

  it('is disabled for those who may not create', async () => {
    await toolbox(false);
    const add = screen.getByRole('button', { name: 'Add a new project' });
    expect(add).toHaveAttribute('aria-disabled', 'true');
    expect(add).toHaveAccessibleDescription('Project creators');
  });

  it('opens the dialog for a creator', async () => {
    await toolbox(true);
    fireEvent.click(screen.getByRole('button', { name: 'Add a new project' }));
    expect(await screen.findByRole('dialog', { name: 'Create new project' })).toBeInTheDocument();
  });

  it('creates, opens the new project, or says why not', async () => {
    const store = await projectStore([
      project('HOME'),
      project('MX-NEW', { role: 'admin', title: { en: 'Reefs' } }),
    ]);
    const create = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: 'name_taken' })
      .mockResolvedValueOnce({ ok: true, project: project('MX-NEW') });
    const onOpenChange = vi.fn();
    render(
      <ThemeProvider>
        <ProjectsContext value={store}>
          <CreateProjectDialog open onOpenChange={onOpenChange} create={create} />
        </ProjectsContext>
      </ThemeProvider>,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Create new project' });
    fireEvent.change(within(dialog).getByLabelText('Project name (english)'), {
      target: { value: 'Reefs' },
    });
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Create' })));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Name not available');
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Create' })));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(store.getSnapshot().current?.id).toBe('MX-NEW');
  });

  it('counts characters as the API does and stays open while creating', async () => {
    const store = await projectStore([project('HOME')]);
    let answer: (r: unknown) => void = () => {};
    const create = vi.fn(() => new Promise((r) => (answer = r)));
    const onOpenChange = vi.fn();
    render(
      <ThemeProvider>
        <ProjectsContext value={store}>
          <CreateProjectDialog open onOpenChange={onOpenChange} create={create as never} />
        </ProjectsContext>
      </ThemeProvider>,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Create new project' });
    const field = within(dialog).getByLabelText('Project name (english)');
    // 49 letters and an emoji: 50 characters, 51 UTF-16 units.
    fireEvent.change(field, { target: { value: `${'a'.repeat(49)}🌊` } });
    act(() => fireEvent.click(within(dialog).getByRole('button', { name: 'Create' })));
    expect(create).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toBeDisabled();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onOpenChange).not.toHaveBeenCalled();
    await act(async () => answer({ ok: false, error: 'name_taken' }));
  });
});
