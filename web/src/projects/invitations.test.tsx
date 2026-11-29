// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { type Session, SessionContext, type SessionState } from '@/auth/session';
import { axeViolations } from '@/test/axe';
import { project, projectStore } from '@/test/projects';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { InvitationGate } from './InvitationGate';
import {
  createInvitationsApi,
  decodePreview,
  type InvitationPreview,
  type InvitationsApi,
  invitationOf,
  withoutInvitation,
} from './invitations';
import { InviteDialog } from './InviteDialog';
import { ProjectsContext } from './store';

const PREVIEW = {
  state: 'open' as const,
  projectId: 'P',
  projectTitle: { en: 'Alps' },
  email: 'guest@example.org',
  forYou: null,
};

describe('invitation helpers', () => {
  it('reads and drops the token of a URL', () => {
    expect(invitationOf('http://app.test/?project=P&invitation=abc')).toBe('abc');
    expect(invitationOf('http://app.test/?project=P')).toBeNull();
    expect(withoutInvitation('http://app.test/?project=P&invitation=abc#map=1/2/3')).toBe(
      'http://app.test/?project=P#map=1/2/3',
    );
  });

  it('decodes a preview and calls the routes', async () => {
    expect(decodePreview({ ...PREVIEW, state: 'odd' })).toBeNull();
    expect(decodePreview(PREVIEW)).toEqual(PREVIEW);
    expect(decodePreview({ state: 'expired', email: 'x' })).toEqual({ state: 'expired' });
    const fetchFn = vi.fn(async (url: string) =>
      url.endsWith('/accept')
        ? Response.json({ error: 'wrong_account' }, { status: 403 })
        : Response.json({ error: 'not_found' }, { status: 404 }),
    );
    const api = createInvitationsApi(fetchFn as unknown as typeof fetch);
    await expect(api.preview('t')).resolves.toEqual({ ok: true, value: null });
    await expect(api.accept('t')).resolves.toEqual({ ok: false, error: 'wrong_account' });
    expect(fetchFn).toHaveBeenLastCalledWith('/api/projects/invitations/accept', {
      credentials: 'same-origin',
      method: 'POST',
      body: JSON.stringify({ token: 't' }),
      headers: { 'content-type': 'application/json' },
    });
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

const signedIn = (email: string) =>
  ({ status: 'signed_in', user: { id: 7, email, language: 'en', isRoot: false } }) as SessionState;

async function gate(state: SessionState, preview: InvitationPreview | null = PREVIEW) {
  // The API tells whether the session is the invited address.
  const forYou =
    state.status === 'signed_in' ? state.user.email.toLowerCase() === PREVIEW.email : null;
  const answer = preview?.state === 'open' ? { ...preview, forYou } : preview;
  const store = await projectStore([project('HOME'), project('P', { title: { en: 'Alps' } })]);
  const api: InvitationsApi = {
    invite: vi.fn(),
    preview: vi.fn(async () => ({ ok: true as const, value: answer })),
    accept: vi.fn(async () => ({ ok: true as const, value: { projectId: 'P' } })),
  };
  let href = 'http://app.test/?invitation=tok';
  const replace = vi.fn((next: string) => void (href = next));
  render(
    <ThemeProvider>
      <SessionContext value={session(state)}>
        <ProjectsContext value={store}>
          <InvitationGate api={api} href={() => href} replace={replace} />
        </ProjectsContext>
      </SessionContext>
    </ThemeProvider>,
  );
  const dialog = await screen.findByRole('dialog', { name: 'Invitation' });
  return { dialog, api, store, replace, href: () => href };
}

describe('InvitationGate', () => {
  it('asks a visitor to log in with the invited address', async () => {
    const { dialog } = await gate({ status: 'signed_out' });
    expect(
      await within(dialog).findByText(
        /You are invited to join the project Alps as guest@example.org/,
      ),
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Login' }));
    expect(await screen.findByRole('textbox', { name: 'Email' })).toHaveValue('guest@example.org');
  });

  it('accepts for the invited account, opens the project and drops the token', async () => {
    const { dialog, api, store, href } = await gate(signedIn('Guest@Example.org'));
    await act(async () =>
      fireEvent.click(
        await within(dialog).findByRole('button', {
          name: 'Accept invitation to the project Alps',
        }),
      ),
    );
    expect(api.accept).toHaveBeenCalledWith('tok');
    expect(store.getSnapshot().current?.id).toBe('P');
    expect(href()).toBe('http://app.test/');
  });

  it('says when another account is signed in, or the link is spent, and passes axe', async () => {
    const { dialog } = await gate(signedIn('other@example.org'));
    expect(
      await within(dialog).findByText(
        /This invitation is for guest@example.org, and you are logged in as other@example.org/,
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: 'Log out and log in as guest@example.org' }),
    ).toBeEnabled();
    expect(within(dialog).queryByRole('button', { name: /Accept/ })).not.toBeInTheDocument();
    expect(await axeViolations(dialog)).toEqual([]);
  });

  it('says when the link is not valid', async () => {
    const { dialog } = await gate({ status: 'signed_out' }, null);
    expect(
      await within(dialog).findByText('This invitation link is not valid.'),
    ).toBeInTheDocument();
  });
});

describe('InviteDialog', () => {
  it('sends an invitation and says what the API refused', async () => {
    const invite = vi
      .fn<InvitationsApi['invite']>()
      .mockResolvedValueOnce({ ok: true, value: { email: 'g@example.org' } })
      .mockResolvedValueOnce({ ok: false, error: 'already_member' });
    const api: InvitationsApi = { invite, preview: vi.fn(), accept: vi.fn() };
    render(
      <ThemeProvider>
        <InviteDialog projectId="P" open onOpenChange={() => {}} api={api} />
      </ThemeProvider>,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Invite a new member' });
    fireEvent.change(within(dialog).getByLabelText('Email'), {
      target: { value: 'g@example.org' },
    });
    fireEvent.change(within(dialog).getByLabelText('Message (optional)'), {
      target: { value: 'Join us {{link}}' },
    });
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Invite' })));
    expect(invite).toHaveBeenCalledWith('P', 'g@example.org', 'Join us {{link}}');
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      'Invitation sent to g@example.org',
    );
    fireEvent.change(within(dialog).getByLabelText('Email'), {
      target: { value: 'pub@example.org' },
    });
    await act(async () => fireEvent.click(within(dialog).getByRole('button', { name: 'Invite' })));
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      'A member with this email already exists',
    );
    expect(within(dialog).getByText(/Write \{\{link\}\} where the link goes/)).toBeInTheDocument();
  });
});
