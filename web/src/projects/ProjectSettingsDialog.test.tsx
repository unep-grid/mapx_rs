// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

import { type Session, SessionContext, type SessionState } from '@/auth/session';
import { axeViolations } from '@/test/axe';
import { project, projectStore } from '@/test/projects';
import { ToolboxTab } from '@/shell/ToolboxTab';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { ProjectSettingsDialog } from './ProjectSettingsDialog';
import { decodeSettings, type Draft, type SaveResult, type SettingsApi } from './settings';
import { ProjectsContext } from './store';

const SETTINGS = decodeSettings({
  id: 'P',
  title: { en: 'Alps' },
  description: { en: 'Mountains' },
  topics: ['environment'],
  countries: ['CHE'],
  mapBoundaryType: 'un',
  isPublic: true,
  allowJoin: false,
  modifiedAt: 'v1',
}) as Draft;

function fakeApi(results: SaveResult[] = []) {
  const saved: Draft[] = [];
  const api: SettingsApi = {
    get: vi.fn(async () => structuredClone(SETTINGS)),
    save: vi.fn(async (_id: string, d: Draft): Promise<SaveResult> => {
      saved.push(d);
      return results.shift() ?? { ok: true, settings: d };
    }),
  };
  return { api, saved };
}

async function open(api: SettingsApi, onSaved = vi.fn(), onOpenChange = vi.fn()) {
  render(
    <ThemeProvider>
      <ProjectSettingsDialog
        projectId="P"
        open
        onOpenChange={onOpenChange}
        onSaved={onSaved}
        api={api}
      />
    </ThemeProvider>,
  );
  const dialog = await screen.findByRole('dialog', { name: 'Project settings' });
  await within(dialog).findByLabelText('Title (English)');
  return { dialog, onSaved, onOpenChange };
}

describe('ProjectSettingsDialog', () => {
  it('loads the settings, saves the edits and closes', async () => {
    const { api, saved } = fakeApi();
    const { dialog, onSaved, onOpenChange } = await open(api);
    expect(within(dialog).getByLabelText('Title (English)')).toHaveValue('Alps');
    expect(within(dialog).getByRole('checkbox', { name: 'Environment' })).toBeChecked();
    expect(within(dialog).getByRole('checkbox', { name: 'This project is public' })).toBeChecked();

    fireEvent.change(within(dialog).getByLabelText('Title (English)'), {
      target: { value: 'High Alps' },
    });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Oceans' }));
    fireEvent.change(within(dialog).getByLabelText('Default boundary type'), {
      target: { value: 'wmo' },
    });
    fireEvent.click(
      within(dialog).getByRole('checkbox', {
        name: 'Allow non-members to request a membership to this project (only if public)',
      }),
    );
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Save' })));

    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      title: { en: 'High Alps' },
      topics: ['environment', 'oceans'],
      boundaryType: 'wmo',
      allowJoin: true,
      modifiedAt: 'v1',
    });
    expect(onSaved).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('shows the API field errors under their fields and focuses the first one', async () => {
    const { api } = fakeApi([
      { ok: false, error: 'invalid', fields: { 'title.en': 'taken', alias: 'invalid' } },
    ]);
    const { dialog, onSaved } = await open(api);
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Save' })));
    const title = within(dialog).getByLabelText('Title (English)');
    expect(title).toHaveAttribute('aria-invalid', 'true');
    expect(title).toHaveAccessibleDescription('This title already exists');
    expect(within(dialog).getByLabelText('Alias of the project')).toHaveAccessibleDescription(
      /Project alias not valid or already taken/,
    );
    await waitFor(() => expect(title).toHaveFocus());
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      'Some fields need a fix before saving.',
    );
    expect(onSaved).not.toHaveBeenCalled();
  });

  it('checks the map position before asking the API', async () => {
    const { api } = fakeApi();
    const { dialog } = await open(api);
    fireEvent.change(within(dialog).getByLabelText('Camera pitch'), { target: { value: 'steep' } });
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Use extent to center the map' }));
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Save' })));
    expect(api.save).not.toHaveBeenCalled();
    expect(within(dialog).getByLabelText('Camera pitch')).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByLabelText('Max north latitude')).toHaveAccessibleDescription(
      'Required',
    );
  });

  it('keeps a folded language in place while it is typed, and freezes the form while saving', async () => {
    let answer: (r: SaveResult) => void = () => {};
    const { api } = fakeApi();
    vi.mocked(api.save).mockImplementation(() => new Promise((r) => (answer = r)));
    const { dialog } = await open(api);
    fireEvent.click(within(dialog).getByText('Title: Other languages'));
    const de = within(dialog).getByLabelText('Title (Deutsch)');
    de.focus();
    fireEvent.change(de, { target: { value: 'A' } });
    expect(within(dialog).getByLabelText('Title (Deutsch)')).toBe(de);
    expect(de).toHaveFocus();
    act(() => fireEvent.click(within(dialog).getByRole('button', { name: 'Save' })));
    expect(api.save).toHaveBeenCalledWith('P', expect.anything(), 'en');
    expect(within(dialog).getByLabelText('Title (English)')).toBeDisabled();
    await act(async () => answer({ ok: false, error: 'failed' }));
    expect(within(dialog).getByLabelText('Title (English)')).toBeEnabled();
  });

  it('says when another admin saved meanwhile, and keeps the edits', async () => {
    const { api } = fakeApi([{ ok: false, error: 'conflict' }]);
    const { dialog, onOpenChange } = await open(api);
    fireEvent.change(within(dialog).getByLabelText('Title (English)'), {
      target: { value: 'Mine' },
    });
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Save' })));
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      'Another admin saved these settings meanwhile.',
    );
    expect(within(dialog).getByLabelText('Title (English)')).toHaveValue('Mine');
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it('opens the other languages when one has a text, and passes axe', async () => {
    const { api } = fakeApi();
    vi.mocked(api.get).mockResolvedValue({
      ...structuredClone(SETTINGS),
      title: { en: 'Alps', de: 'Alpen' },
    });
    const { dialog } = await open(api);
    expect(within(dialog).getByLabelText('Title (Deutsch)')).toBeVisible();
    expect(await axeViolations(dialog)).toEqual([]);
  });

  it('says when the settings cannot be loaded', async () => {
    const api: SettingsApi = { get: vi.fn(async () => null), save: vi.fn() };
    render(<ProjectSettingsDialog projectId="P" open onOpenChange={() => {}} api={api} />);
    expect(await screen.findByText('The settings could not be loaded.')).toBeInTheDocument();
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

describe('Toolbox project tools', () => {
  const USER: SessionState = {
    status: 'signed_in',
    user: { id: 1, email: 'a@x.org', language: 'en' },
  } as SessionState;

  async function toolbox(state: SessionState, role: 'guest' | 'member' | 'publisher' | 'admin') {
    const store = await projectStore([project('P', { role })], 'http://app.test/?project=P');
    render(
      <ThemeProvider>
        <SessionContext value={session(state)}>
          <ProjectsContext value={store}>
            <ToolboxTab onResetLayout={() => {}} />
          </ProjectsContext>
        </SessionContext>
      </ThemeProvider>,
    );
  }

  it('are listed for anonymous visitors, unavailable, saying to sign in', async () => {
    await toolbox({ status: 'signed_out' }, 'guest');
    const settings = within(screen.getByRole('region', { name: 'Projects' })).getByRole('button', {
      name: 'Project configuration',
    });
    expect(settings).toHaveAttribute('aria-disabled', 'true');
    expect(settings).toHaveAccessibleDescription('Sign in');
  });

  it('follow the role: settings for admins only', async () => {
    await toolbox(USER, 'publisher');
    const group = screen.getByRole('region', { name: 'Projects' });
    // Allowed but not built yet: soon.
    expect(
      within(group).getByRole('button', { name: 'Manage external views' }),
    ).toHaveAccessibleDescription('Soon');
    // Not allowed: the role it needs.
    const settings = within(group).getByRole('button', { name: 'Project configuration' });
    expect(settings).toHaveAttribute('aria-disabled', 'true');
    expect(settings).toHaveAccessibleDescription('Admins');
    fireEvent.click(settings);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('need an open project, root included', async () => {
    const store = await projectStore([], 'http://app.test/');
    render(
      <ThemeProvider>
        <SessionContext
          value={session({
            status: 'signed_in',
            user: { id: 1, email: 'r@x.org', language: 'en', isRoot: true },
          } as SessionState)}>
          <ProjectsContext value={store}>
            <ToolboxTab onResetLayout={() => {}} />
          </ProjectsContext>
        </SessionContext>
      </ThemeProvider>,
    );
    const settings = screen.getByRole('button', { name: 'Project configuration' });
    expect(settings).toHaveAccessibleDescription('Open a project');
    fireEvent.click(settings);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('open the settings for an admin', async () => {
    await toolbox(USER, 'admin');
    const button = screen.getByRole('button', { name: 'Project configuration' });
    expect(button).not.toHaveAttribute('aria-disabled');
    fireEvent.click(button);
    expect(await screen.findByRole('dialog', { name: 'Project settings' })).toBeInTheDocument();
  });
});
