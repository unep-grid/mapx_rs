// SPDX-License-Identifier: GPL-3.0-or-later
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

import { axeViolations } from '@/test/axe';

import { LoginButton } from './LoginButton';
import { type Result, type Session, SessionContext, type SessionState } from './session';

function fakeSession(initial: SessionState = { status: 'signed_out' }) {
  let state = initial;
  const listeners = new Set<() => void>();
  const set = (s: SessionState) => {
    state = s;
    for (const l of listeners) l();
  };
  const session = {
    subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
    getSnapshot: () => state,
    refresh: vi.fn(async () => {}),
    requestCode: vi.fn(async (): Promise<Result> => ({ ok: true })),
    signIn: vi.fn(async (email: string): Promise<Result> => {
      set({ status: 'signed_in', user: { id: 1, email, language: 'en' } });
      return { ok: true };
    }),
    signOut: vi.fn(async () => set({ status: 'signed_out' })),
  } satisfies Session;
  return session;
}

function setup(session = fakeSession()) {
  render(
    <SessionContext value={session}>
      <LoginButton />
    </SessionContext>,
  );
  return session;
}

const email = () => screen.getByLabelText('Email');
const code = () => screen.getByLabelText('Insert the single usage password');

describe('LoginDialog', () => {
  it('asks for the email, then the code, and signs in', async () => {
    const s = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Login' }));
    const dialog = await screen.findByRole('dialog', { name: 'Log in' });
    expect(email()).toHaveFocus();
    fireEvent.change(email(), { target: { value: 'ada@example.org' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(code()).toHaveFocus());
    expect(s.requestCode).toHaveBeenCalledWith('ada@example.org', 'en');
    expect(dialog).toHaveTextContent('ada@example.org');
    const logIn = screen.getByRole('button', { name: 'Log in' });
    expect(logIn).toBeDisabled();
    fireEvent.change(code(), { target: { value: '01 23a45' } });
    expect(code()).toHaveValue('012345');
    fireEvent.submit(code());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(s.signIn).toHaveBeenCalledWith('ada@example.org', '012345', 'en');
    expect(screen.getByRole('button', { name: 'User status: ada@example.org' })).toHaveTextContent('ada@example.org');
  });

  it('shows refusals in the dialog and marks the field', async () => {
    const s = setup();
    s.requestCode.mockResolvedValueOnce({ ok: false, error: 'email_invalid' });
    fireEvent.click(screen.getByRole('button', { name: 'Login' }));
    fireEvent.submit(await screen.findByLabelText('Email'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Enter a valid email address.');
    expect(email()).toHaveAttribute('aria-invalid', 'true');
    expect(email()).toHaveAccessibleDescription(/Enter a valid email address/);

    fireEvent.change(email(), { target: { value: 'a@x.org' } });
    fireEvent.submit(email());
    await waitFor(() => expect(code()).toBeInTheDocument());
    s.signIn.mockResolvedValueOnce({ ok: false, error: 'code_expired' });
    fireEvent.change(code(), { target: { value: '123456' } });
    fireEvent.submit(code());
    expect(await screen.findByRole('alert')).toHaveTextContent('This code has expired or was already used. Send a new one.');
    expect(code()).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('goes back to the email step and can send a new code', async () => {
    const s = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Login' }));
    fireEvent.change(await screen.findByLabelText('Email'), { target: { value: 'a@x.org' } });
    fireEvent.submit(email());
    await waitFor(() => expect(code()).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Send a new code' }));
    await waitFor(() => expect(s.requestCode).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole('button', { name: 'Use another email' }));
    await waitFor(() => expect(email()).toHaveFocus());
    expect(email()).toHaveValue('a@x.org');
  });

  it('shows the user status with Log out when signed in', async () => {
    const s = setup(fakeSession({ status: 'signed_in', user: { id: 1, email: 'ada@example.org', language: null } }));
    fireEvent.click(screen.getByRole('button', { name: 'User status: ada@example.org' }));
    const dialog = await screen.findByRole('dialog', { name: 'User status' });
    expect(dialog).toHaveTextContent('Signed in as ada@example.org');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Log out' })));
    expect(s.signOut).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Login' })).toBeInTheDocument();
  });

  it('has no axe violations in either step', async () => {
    setup();
    fireEvent.click(screen.getByRole('button', { name: 'Login' }));
    await screen.findByRole('dialog');
    expect(await axeViolations()).toEqual([]);
    fireEvent.change(email(), { target: { value: 'a@x.org' } });
    fireEvent.submit(email());
    await waitFor(() => expect(code()).toBeInTheDocument());
    expect(await axeViolations()).toEqual([]);
  });
});
